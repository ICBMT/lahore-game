import { toWorld, nearestRoad, Pt } from "./data";
import { LANDMARKS } from "./landmarks";
import type { VType } from "./models";

export interface Stage {
  type: "goto" | "checkpoints" | "collect" | "chase" | "escape" | "enter";
  text: string;
  points?: Pt[];
  vehicle?: VType;
  time?: number;
  wanted?: number;
  say?: string;
}
export interface Mission { id: string; title: string; urdu: string; giver: string; brief: string; reward: number; start: Pt; stages: Stage[] }

export const snap = (x: number, z: number): Pt => {
  const r = nearestRoad(x, z, 500, (s) => s.c !== 0 && s.ya < 0.3 && s.yb < 0.3);
  return r ? [r.x, r.z] : [x, z];
};
const at = (lat: number, lon: number) => snap(...toWorld(lat, lon));
const lm = (name: string, dz = 0): Pt => {
  const l = LANDMARKS.find((l) => l.name.startsWith(name))!;
  return snap(l.x, l.z + dz);
};

export function makeMissions(): Mission[] {
  return [
    {
      id: "nashta", title: "Sunday Nashta", urdu: "اتوار کا ناشتہ", giver: "Ammi Jaan", reward: 2500,
      brief: "Guests are home! Bring halwa puri from Gawalmandi to Delhi Gate before it goes cold.",
      start: at(31.5856, 74.3106),
      stages: [
        { type: "goto", text: "Pick up halwa puri at Gawalmandi Food Street", points: [at(31.5721, 74.3188)], say: "Halwa wala: 'Garam garam, ustad! Bhaago!'" },
        { type: "goto", text: "Deliver it to Delhi Gate while it is hot", points: [lm("Delhi Gate", 25)], time: 150, say: "Ammi: 'Shabash puttar! Lassi bhi le aate...'" },
      ],
    },
    {
      id: "rickshaw", title: "Rickshaw Raja", urdu: "رکشہ راجہ", giver: "Ustad Bashir", reward: 4000,
      brief: "Ustad Bashir's knee is bad. Take his rickshaw and drop a passenger from Anarkali to Liberty.",
      start: at(31.5693, 74.309),
      stages: [
        { type: "enter", text: "Get into the green rickshaw", vehicle: "rickshaw" },
        { type: "goto", text: "Pick up Baji Nasreen at Anarkali Bazaar", points: [at(31.5679, 74.3085)], say: "Baji: 'Liberty chalo. Meter se ya theka?'" },
        { type: "goto", text: "Drive her to Liberty Market", points: [lm("Liberty", 40)], time: 420, say: "Baji: 'Achha chalaya. Yeh lo, keep the change.'" },
      ],
    },
    {
      id: "chor", title: "Chor! Pakro!", urdu: "چور پکڑو", giver: "Shopkeeper Haji sahib", reward: 6000,
      brief: "A snatcher on a motorbike grabbed Haji sahib's cash bag. Ram him or block him.",
      start: at(31.5112, 74.3455),
      stages: [{ type: "chase", text: "Chase the thief and knock him off (stay within 250 m)", say: "Haji sahib: 'Allah tumhara bhala kare!'" }],
    },
    {
      id: "heritage", title: "Shahi Guzargah", urdu: "شاہی گزرگاہ", giver: "Tour Guide Sana", reward: 3500,
      brief: "Walk the old royal route: Delhi Gate, Wazir Khan, Sunehri Masjid and on to the Badshahi Mosque.",
      start: lm("Delhi Gate", 25),
      stages: [{ type: "checkpoints", text: "Follow the Royal Trail", points: [lm("Delhi Gate"), lm("Wazir Khan"), lm("Sunehri"), snap(...toWorld(31.5846, 74.316)), snap(...toWorld(31.5881, 74.3122))], say: "Sana: 'Now you know the real Lahore.'" }],
    },
    {
      id: "race", title: "Mall Road GP", urdu: "مال روڈ ریس", giver: "Hamza 'Turbo' Butt", reward: 8000,
      brief: "Midnight-style sprint down The Mall: Museum, GPO, Charing Cross and along to the canal.",
      start: at(31.5678, 74.3092),
      stages: [
        { type: "enter", text: "Take the black Corolla", vehicle: "corolla" },
        { type: "checkpoints", text: "Hit every checkpoint", time: 190, points: [at(31.5657, 74.3142), at(31.5622, 74.3195), at(31.5598, 74.325), at(31.5555, 74.3335), at(31.551, 74.3428), at(31.547, 74.3525)], say: "Turbo: 'Kya speed hai! Paisay pakro.'" },
      ],
    },
    {
      id: "basant", title: "Bo Kata!", urdu: "بو کاٹا", giver: "Chacha Patangbaz", reward: 3000,
      brief: "Basant memories: seven cut kites have landed around the old city. Collect them.",
      start: lm("Lohari Gate", 20),
      stages: [{ type: "collect", text: "Collect the fallen kites", time: 300, points: ([[31.5778, 74.3142], [31.579, 74.316], [31.58, 74.3125], [31.5815, 74.318], [31.5798, 74.3205], [31.578, 74.3185], [31.577, 74.317]] as Pt[]).map(([a, b]) => at(a, b)), say: "Chacha: 'Bo kataaa! Sher da puttar!'" }],
    },
    {
      id: "heat", title: "Thana Chase", urdu: "تھانے سے فرار", giver: "Mysterious Malik", reward: 10000,
      brief: "A 'borrowed' car, a crowded city and very unhappy police. Shake them off, then lie low.",
      start: at(31.5606, 74.3235),
      stages: [
        { type: "escape", text: "Lose your wanted level: keep your distance from police", wanted: 3 },
        { type: "goto", text: "Lie low at Packages Mall parking", points: [lm("Packages", 50)], say: "Malik: 'Kamaal! Nobody saw anything.'" },
      ],
    },
    {
      id: "final", title: "Lahore Lahore Aye", urdu: "لاہور لاہور اے", giver: "Dada Abbu", reward: 25000,
      brief: "Dada wants one last grand tour of his city, from the Minar to Shalimar. Drive gently, he's watching.",
      start: lm("Minar", 80),
      stages: [
        { type: "enter", text: "Start Dada's old Mehran", vehicle: "mehran" },
        { type: "goto", text: "Salaam at Data Darbar", points: [lm("Data Darbar", 50)], say: "Dada: 'Yahan se koi khali haath nahi jata.'" },
        { type: "goto", text: "Show him the Chauburji", points: [lm("Chauburji", 30)], say: "Dada: 'Hum yahan cricket khelte the.'" },
        { type: "goto", text: "Past the Railway Station", points: [lm("Lahore Railway", 50)], say: "Dada: 'Is station ne bohat kuch dekha hai.'" },
        { type: "goto", text: "Finish at Shalimar Gardens", points: [lm("Shalimar", 165)], say: "Dada: 'Jine Lahore nahi vekhya, o jamya nahi.'" },
      ],
    },
  ];
}
