import type { ArtZone } from './corridor.ts'

// Minimum perceptual roughness, probe gain for dielectric and metallic pixels.
// The last two entries are interpolated with the texture's B channel.
const finishes = {
  matte: [0.88, 0, 0],
  masonry: [0.74, 0.09, 0.09],
  paint: [0.46, 0.34, 0.85],
  floor: [0.24, 0.95, 1],
  metal: [0.17, 0.88, 1],
  corroded: [0.4, 0.08, 0.87],
  wet: [0.12, 1, 1],
  glass: [0.1, 1, 1],
  emitter: [0.65, 0, 0],
  plastic: [0.52, 0.23, 0.23],
  unknown: [0.8, 0, 0],
} as const

type Finish = keyof typeof finishes
const names: [Finish, RegExp][] = [
  [
    'matte',
    /^(?:.*(?:decal|crack|bulletholes|garbage|paper|cardboard)|_StickyLabel|Poster|封条|bag_cement|cloth|Styrofoam|MI_vmkpdbeia|soil|fungus|pallete|package|RUN)/i,
  ],
  ['masonry', /^(Reserve_(Bricks|Stucco|Plitka))/],
  ['emitter', /^(chemlight|Old_Bunker_Light_Emissive|E_1$)/],
  ['glass', /^(glass|FloorObservationWindow|Indoor_door_observationwindow_003)$/],
  ['wet', /^(water 1|puddle|Water1)$/],
  ['floor', /^Corridor2_Fl/],
  ['corroded', /^Reserve_(Green_Rusted|Metall_Floor_Rust|Rust|OldPipe)/],
  ['plastic', /^(Wires|PlasticContainer|Reserve_Wires|Clipboard|case_|StorageBox)/],
  ['floor', /^Reserve_Shaft_white_002$/],
  [
    'paint',
    /^(Corridor2_Wall|Ceiling|Shaftwall|FR_2|Wall_001|Control|Console_|Door_Control|Old_Electrical|Server_Base|Locker|Drum|military_|bidon|cupboard|Food_barrel|材质_001|metal_door|Toolcart)/,
  ],
  [
    'metal',
    /^(MetalPlate|Explosion-ProofLamp|Lum_lamp|lamp23|Universal_|Flange|Flatbed|Pipeline|Pipes|Staircase|roof_furniture|rifle_shell|steel|hammer_color|heater|pump|Reserve_(Chain|Metal_Wires)|Waterprocessor|管道|FR_1|telfer)/,
  ],
]
const shaft = 'Assets/Arts/GLB/地堡_竖井/Materials/'
const corridor = 'Assets/Arts/GLB/BTW_走廊2/'
const aoSources = new Set([
  corridor + 'Transportbox/Materials/hammer_color.mat',
  'Assets/Arts/GLB/地堡_过渡走道1/植物/Materials/MI_vmkpdbeia.mat',
])

// Unity graph connects _ to U and __1 to V. Browser images start at the
// top, so the V offset changes sign. Hue is in degrees per second.
const motion: Partial<Record<ArtZone, Record<string, readonly [number, number, number, number]>>> =
  {
    shaft: {
      [shaft + '管道.mat']: [0, 0.19, 3, 20],
      [shaft + 'Reserve_Shaft_white_002.mat']: [0.005, 0, 0, 0.25],
    },
    'corridor-02': { [corridor + 'Pipes/Materials/Pipes5.mat']: [0, -0.15, 0, 4] },
  }

export function surfaceProfile(zone: ArtZone, source: string) {
  const name = source.slice(source.lastIndexOf('/') + 1, -4)
  const finish = names.find(([, test]) => test.test(name))?.[0] ?? 'unknown'
  return {
    finish,
    flow: motion[zone]?.[source],
    response: finishes[finish],
    ao: aoSources.has(source),
  }
}
