/**
 * "Read plan with AI" (M4): sends the floor's plan image to Claude through the API, waits for the
 * draft, loads it into the editor as one undo step and lets the user keep, discard or re-run it.
 * The draft never replaces existing work without a confirmation.
 */
import type {
  DetectBody,
  DetectionDraft,
  DetectionInfo,
  DetectionJob,
  FloorDto,
  PlanDoc,
} from '@floorplan/plan-schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api/client';
import './ai.css';
import {
  STAGE_LABEL,
  draftSummary,
  elapsed,
  hasWork,
  replaceWarning,
  scaleNote,
  usageSummary,
} from './draft';

interface Baseline {
  plan: PlanDoc;
  mPerPx: number;
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'starting' }
  | { kind: 'running'; job: DetectionJob }
  /** Finished, but the user chose not to replace their work yet. */
  | { kind: 'ready'; job: DetectionJob }
  /** `error`: a later "Read again" failed; the draft under review stays. */
  | { kind: 'review'; job: DetectionJob; draft: DetectionDraft; baseline: Baseline; error?: string }
  | { kind: 'failed'; message: string };

type PlanType = NonNullable<DetectBody['planType']>;

const POLL_MS = 2000;

// The plan to put back for a draft still under review. Survives switching floors (the panel is
// keyed by floor), not a page reload.
const reviews = new Map<string, { job: DetectionJob; draft: DetectionDraft; baseline: Baseline }>();
const jobKey = (j: DetectionJob) => `${j.floorId}@${j.startedAt}`;

// Finished reads already handled (loaded, kept, discarded, cancelled or failed), kept in
// localStorage so a reload does not offer an old draft again. A per-viewer convenience: if
// storage is blocked, the confirmation before replacing work still protects the plan.
const HANDLED_KEY = 'fp-ai-read-handled';
function readHandled(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(HANDLED_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
const isHandled = (j: DetectionJob) => readHandled().includes(jobKey(j));
function markHandled(j: DetectionJob): void {
  try {
    const list = [...readHandled().filter((k) => k !== jobKey(j)), jobKey(j)].slice(-200);
    localStorage.setItem(HANDLED_KEY, JSON.stringify(list));
  } catch {
    // Storage unavailable: see above.
  }
}

/** Where to go when a read ends without a new draft: back to the review, else idle. */
function afterRead(floorId: string, error?: string): Phase {
  const r = reviews.get(floorId);
  if (r) return { kind: 'review', ...r, error };
  return error ? { kind: 'failed', message: error } : { kind: 'idle' };
}

let infoPromise: Promise<DetectionInfo> | null = null;
const loadInfo = () => {
  infoPromise ??= api.detectionInfo().catch((err: unknown) => {
    infoPromise = null;
    throw err;
  });
  return infoPromise;
};

export interface AiReadPanelProps {
  floor: FloorDto;
  /** Replace the editor's plan and scale (one undo step). */
  onLoadPlan(plan: PlanDoc, mPerPx: number): void;
  /** A draft of this floor is under review (the editor tints AI walls). */
  onReviewChange(reviewing: boolean): void;
}

export function AiReadPanel({ floor, onLoadPlan, onReviewChange }: AiReadPanelProps) {
  const [info, setInfo] = useState<DetectionInfo | null>(null);
  const [infoError, setInfoError] = useState(false);
  const [planType, setPlanType] = useState<PlanType>('architect');
  const [phase, setPhase] = useState<Phase>(() => {
    const r = reviews.get(floor.id);
    return r ? { kind: 'review', ...r } : { kind: 'idle' };
  });
  const [now, setNow] = useState(() => Date.now());

  // Latest floor for callbacks that run after a poll.
  const floorRef = useRef(floor);
  useEffect(() => {
    floorRef.current = floor;
  }, [floor]);

  useEffect(() => {
    let live = true;
    loadInfo().then(
      (i) => live && setInfo(i),
      () => live && setInfoError(true),
    );
    return () => {
      live = false;
    };
  }, []);

  // Pick up a read that is still running (started before switching floors).
  useEffect(() => {
    if (reviews.has(floor.id)) return;
    const ctl = new AbortController();
    api.getDetection(floor.id, ctl.signal).then(
      (job) => {
        // Only while nothing else happened: a read the user just started wins.
        if (job.status === 'running') {
          setPhase((p) => (p.kind === 'idle' ? { kind: 'running', job } : p));
        } else if (job.status === 'done' && job.draft && !isHandled(job)) {
          setPhase((p) => (p.kind === 'idle' ? { kind: 'ready', job } : p));
        }
      },
      () => undefined, // 404: no read yet.
    );
    return () => ctl.abort();
  }, [floor.id]);

  // A re-run of a draft under review keeps the draft (and its violet walls) until it ends.
  const reviewing =
    phase.kind === 'review' ||
    ((phase.kind === 'running' || phase.kind === 'starting') && reviews.has(floor.id));
  useEffect(() => {
    onReviewChange(reviewing);
  }, [reviewing, onReviewChange]);
  useEffect(() => () => onReviewChange(false), [onReviewChange]);

  /** Load a finished draft, after a confirmation if the floor has work on it. */
  const load = useCallback(
    (job: DetectionJob) => {
      const draft = job.draft;
      if (!draft) {
        markHandled(job);
        setPhase(afterRead(job.floorId, 'The AI read finished without a draft.'));
        return;
      }
      const current = floorRef.current;
      if (hasWork(current.plan) && !window.confirm(replaceWarning(current.plan))) {
        if (reviews.has(current.id)) {
          // Declined a re-run's draft: stay on the draft under review.
          markHandled(job);
          setPhase(afterRead(current.id, 'The new draft was not loaded.'));
        } else {
          setPhase({ kind: 'ready', job });
        }
        return;
      }
      markHandled(job);
      // Discard puts back the plan from before the first draft, even after "Read again".
      const baseline = reviews.get(current.id)?.baseline ?? {
        plan: current.plan,
        mPerPx: current.scale.mPerPx,
      };
      reviews.set(current.id, { job, draft, baseline });
      onLoadPlan(draft.plan, draft.mPerPx);
      setPhase({ kind: 'review', job, draft, baseline });
    },
    [onLoadPlan],
  );

  // Poll the running job: the next check is scheduled only after the previous one settled, so a
  // slow answer never overlaps the next and a finished read is handled once.
  const runningJob = phase.kind === 'running' ? phase.job : null;
  const runningKey = runningJob ? jobKey(runningJob) : null;
  const runningRef = useRef(runningJob);
  useEffect(() => {
    runningRef.current = runningJob;
  }, [runningJob]);
  useEffect(() => {
    const first = runningRef.current;
    if (!runningKey || !first) return;
    const ctl = new AbortController();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      let job: DetectionJob;
      try {
        job = await api.getDetection(first.floorId, ctl.signal);
      } catch (err) {
        if (!ctl.signal.aborted) {
          setPhase(afterRead(first.floorId, `Lost track of the AI read: ${errorText(err)}`));
        }
        return;
      }
      if (ctl.signal.aborted) return;
      if (job.startedAt !== first.startedAt) {
        setPhase(afterRead(first.floorId));
        return;
      }
      if (job.status === 'running') {
        setPhase({ kind: 'running', job });
        timer = setTimeout(() => void poll(), POLL_MS);
      } else if (job.status === 'done') {
        load(job);
      } else {
        markHandled(job);
        setPhase(
          afterRead(
            job.floorId,
            job.status === 'failed' ? (job.error ?? 'The AI read failed.') : undefined,
          ),
        );
      }
    };
    timer = setTimeout(() => void poll(), POLL_MS);
    return () => {
      ctl.abort();
      clearInterval(tick);
      clearTimeout(timer);
    };
  }, [runningKey, load]);

  const start = async () => {
    setPhase({ kind: 'starting' });
    try {
      const job = await api.startDetection(floor.id, { planType });
      setNow(Date.now());
      setPhase({ kind: 'running', job });
    } catch (err) {
      setPhase(afterRead(floor.id, errorText(err)));
    }
  };

  const cancel = async () => {
    if (phase.kind !== 'running') return;
    markHandled(phase.job);
    setPhase(afterRead(floor.id));
    await api.cancelDetection(floor.id).catch(() => undefined);
  };

  const keep = () => {
    reviews.delete(floor.id);
    setPhase({ kind: 'idle' });
  };

  const discard = () => {
    if (phase.kind !== 'review') return;
    if (
      !window.confirm(
        'Discard the AI draft, including any edits made to it, and put back the plan from before?',
      )
    ) {
      return;
    }
    reviews.delete(floor.id);
    onLoadPlan(phase.baseline.plan, phase.baseline.mPerPx);
    setPhase({ kind: 'idle' });
  };

  const hasImage = floor.imageUrl !== null;
  const enabled = info?.enabled === true;
  const busy = phase.kind === 'starting' || phase.kind === 'running';

  return (
    <section className="ai-read" aria-labelledby="ai-read-heading">
      <h3 id="ai-read-heading">Read with AI</h3>

      {phase.kind === 'review' ? (
        <Review
          job={phase.job}
          draft={phase.draft}
          error={phase.error}
          onKeep={keep}
          onDiscard={discard}
          onRerun={() => void start()}
          canRerun={enabled && hasImage}
        />
      ) : phase.kind === 'running' ? (
        <div className="ai-read-progress" role="status" aria-live="polite">
          <span className="ai-read-pulse" aria-hidden="true" />
          <div>
            <p className="ai-read-stage">{STAGE_LABEL[phase.job.stage ?? 'processing']}</p>
            <p className="muted">
              {elapsed(now - Date.parse(phase.job.startedAt))} so far. Usually 1 to 3 minutes.
            </p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={() => void cancel()}>
            Cancel
          </button>
        </div>
      ) : (
        <>
          {phase.kind === 'ready' ? (
            <div className="ai-read-ready" role="status">
              <p>
                A draft is ready
                {phase.job.draft ? `: ${draftSummary(phase.job.draft.plan)}` : ''}.
              </p>
              <button type="button" className="btn btn-primary" onClick={() => load(phase.job)}>
                Load the draft
              </button>
            </div>
          ) : null}
          {phase.kind === 'failed' ? (
            <p className="ai-read-error" role="alert">
              {phase.message}
            </p>
          ) : null}
          <div className="ai-read-start">
            <label className="field">
              <span>Plan type</span>
              <select
                value={planType}
                disabled={busy}
                onChange={(e) => setPlanType(e.target.value as PlanType)}
              >
                <option value="architect">Architect drawing</option>
                <option value="listing">Listing image</option>
              </select>
            </label>
            <button
              type="button"
              className="btn ai-read-button"
              disabled={!enabled || !hasImage || busy}
              onClick={() => void start()}
            >
              {phase.kind === 'starting'
                ? 'Starting...'
                : phase.kind === 'failed'
                  ? 'Try again'
                  : 'Read plan with AI'}
            </button>
          </div>
          <p className="ai-read-note">
            {infoError
              ? 'Could not check whether AI reading is set up.'
              : info && !info.enabled
                ? 'AI reading is off. Set ANTHROPIC_API_KEY for the API (or CLAUDE_BRIDGE_URL for local tests) and restart it.'
                : !hasImage
                  ? 'Upload a plan image first.'
                  : 'Sends this plan image to Anthropic (Claude). Only use sample, public or BrainX-owned plans.'}
          </p>
        </>
      )}
    </section>
  );
}

function Review(props: {
  job: DetectionJob;
  draft: DetectionDraft;
  error?: string;
  canRerun: boolean;
  onKeep(): void;
  onDiscard(): void;
  onRerun(): void;
}) {
  const draft = props.draft;
  const scale = scaleNote(draft);
  const usage = usageSummary(props.job);
  const notes = [...draft.warnings, ...draft.defaulted.map((d) => `Default used for ${d}.`)];
  return (
    <div className="ai-read-review">
      {props.error ? (
        <p className="ai-read-error" role="alert">
          {props.error} The draft below is unchanged.
        </p>
      ) : null}
      <p className="ai-read-summary" role="status">
        Draft loaded: {draftSummary(draft.plan)}. AI walls show in violet until you keep or discard
        the draft.
      </p>
      <p className={scale.warn ? 'ai-read-warn' : 'muted'}>{scale.text}</p>
      {notes.length > 0 ? (
        <details className="ai-read-notes">
          <summary>
            {notes.length === 1 ? '1 thing to check' : `${notes.length} things to check`}
          </summary>
          <ul>
            {notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <p className="ai-read-usage muted">{usage ?? 'Token usage not reported (claude-bridge).'}</p>
      <div className="ai-read-actions">
        <button type="button" className="btn btn-primary" onClick={props.onKeep}>
          Keep draft
        </button>
        <button type="button" className="btn" onClick={props.onDiscard}>
          Discard
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          disabled={!props.canRerun}
          onClick={props.onRerun}
        >
          Read again
        </button>
      </div>
    </div>
  );
}

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return err instanceof Error ? err.message : String(err);
}
