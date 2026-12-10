/** README.txt of the Home Assistant package. Plain text, wrapped for any editor. */
export interface ReadmeInput {
  projectName: string;
  folder: string;
  boundEntities: string[];
  /** The GLB has ceilings or a roof, which hide the rooms from the card's top-down camera. */
  hasCeilingsOrRoof: boolean;
}

export function readmeText(i: ReadmeInput): string {
  const entities =
    i.boundEntities.length > 0
      ? i.boundEntities.map((e) => `  - ${e}`).join('\n')
      : '  (none yet: link devices to entities in the editor, then download again)';
  const warning = i.hasCeilingsOrRoof
    ? `
Note: this model was exported with ceilings or the roof, which hide the rooms
from above. Use "Download HA package" in the app (it exports without them),
or export again with Roof and Ceilings unticked.
`
    : '';
  return `Floor plan 3D: Home Assistant package
Project: ${singleLine(i.projectName)}

Contents
  floorplan3d/${i.folder}/home.glb   3D model used by the card
  floorplan3d/${i.folder}/home.obj   the current plan as OBJ (+ home.mtl), for other
                                     3D tools; built without ceilings and roof, so it
                                     can differ from home.glb if the plan changed
  floor3d-card.yaml                  card configuration to paste into a dashboard
  README.txt                         this file

1. Install floor3d-card (once)
   Tested with floor3d-card v.1.5.3.
   With HACS: HACS > Frontend > search "floor3d-card" > Download, then reload
   the browser.
   Without HACS: download floor3d-card.js from the v.1.5.3 release on
   https://github.com/adizanni/floor3d-card/releases, put it in
   /config/www/floor3d-card/, and add the dashboard resource
   /local/floor3d-card/floor3d-card.js as a JavaScript module
   (Settings > Dashboards > three-dot menu > Resources).

2. Copy the model
   Copy the floorplan3d folder from this zip into /config/www/, so that
   /config/www/floorplan3d/${i.folder}/home.glb exists.
   If /config/www did not exist before, restart Home Assistant once: it
   serves /config/www as /local/ only if the folder existed at start.

3. Add the card
   Open a dashboard > Edit dashboard > Add card > Manual, paste the contents
   of floor3d-card.yaml, and save. A panel view gives the card the most room.

Bound entities
${entities}
  Lights light up, fans spin, and AC, TVs, switches, covers and on/off
  sensors (motion, leak...) change colour with their state. Temperature
  and humidity sensors are not shown. Door sensors must be binary_sensor
  entities with device class door: on (open) swings or slides the door.

Using the card
  Click a light, fan, AC, TV or switch to turn it on or off, or a cover
  to open or close it (sensors and doors only show their state).
  Drag to turn the view, scroll or pinch to zoom. The card opens looking
  over the front wall, so devices on that wall's inside are hidden until
  you turn the view. Small devices such as switches are easier to click
  zoomed in. Each floor has a level button at the top left.

Updating
  Download a new package after changing the plan, copy the folder again
  (replace the files) and paste the new YAML. The model URL carries a
  version (?v=...), so browsers load the new model instead of a cached one.
${warning}
Security
  Home Assistant serves /config/www at /local/ without login, so anyone who
  can reach your Home Assistant can download this model.
`;
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g; // eslint-disable-line no-control-regex
const singleLine = (s: string) => s.replace(CONTROL, ' ').trim();
