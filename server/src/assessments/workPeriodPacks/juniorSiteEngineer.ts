/**
 * Work Period pack: Junior Site Engineer, one week on a G+2 residential building site.
 *
 * The week is one story, so later days depend on earlier ones: Day 1 finds conflicts in the
 * drawings, Day 2 turns the confirmed figures into quantities and a plan, Day 3 tests judgement
 * under pressure, Day 4 changes the design after materials are ordered, and Day 5 asks the
 * candidate to report on the week and close the loop on their own Day 1 list. Candidates can
 * reread their submitted days, so Day 4 and Day 5 are written to need that.
 *
 * Every quantity quoted to candidates or evaluators is computed here from the same table, so the
 * prompt, the key facts and the rubric guidance cannot disagree with each other.
 */

import type { PackTask, WorkPeriodPack } from "./types";

// ---------- quantities (computed once, quoted everywhere) ----------

type FootingRow = { mark: string; nos: number; l: number; b: number; d: number };

const ORIGINAL: FootingRow[] = [
  { mark: "F1", nos: 4, l: 1.5, b: 1.5, d: 0.45 },
  { mark: "F2", nos: 8, l: 1.8, b: 1.8, d: 0.5 },
  { mark: "F3", nos: 4, l: 2.1, b: 2.1, d: 0.55 },
];

const REVISED: FootingRow[] = [
  { mark: "F1", nos: 4, l: 1.5, b: 1.5, d: 0.45 },
  { mark: "F2", nos: 8, l: 1.8, b: 1.8, d: 0.55 },
  { mark: "F3", nos: 4, l: 2.4, b: 2.4, d: 0.65 },
];

const WASTAGE = 1.05; // 5% wastage
const DRY_FACTOR = 1.54; // dry volume = 1.54 x wet volume
const MIX_PARTS = 1 + 1.5 + 3; // nominal M20, 1 : 1.5 : 3
const BAG_M3 = 0.035; // one 50 kg bag of cement
const PCC_THICKNESS = 0.1;
const PCC_PROJECTION = 0.15; // 75 mm each side, so +0.15 m on each plan dimension

const rowVolume = (r: FootingRow) => r.nos * r.l * r.b * r.d;
const totalVolume = (rows: FootingRow[]) => rows.reduce((sum, r) => sum + rowVolume(r), 0);
const pccVolume = (rows: FootingRow[]) =>
  rows.reduce(
    (sum, r) => sum + r.nos * (r.l + PCC_PROJECTION) * (r.b + PCC_PROJECTION) * PCC_THICKNESS,
    0,
  );
const cementBags = (wetVolume: number) =>
  Math.ceil((wetVolume * WASTAGE * DRY_FACTOR) / MIX_PARTS / BAG_M3 - 1e-9);

const fmt = (n: number, digits = 3) => n.toFixed(digits);

export const siteQuantities = {
  original: {
    perMark: ORIGINAL.map((r) => ({ mark: r.mark, volume: rowVolume(r) })),
    total: totalVolume(ORIGINAL),
    withWastage: totalVolume(ORIGINAL) * WASTAGE,
    pcc: pccVolume(ORIGINAL),
    bags: cementBags(totalVolume(ORIGINAL)),
  },
  revised: {
    total: totalVolume(REVISED),
    withWastage: totalVolume(REVISED) * WASTAGE,
    bags: cementBags(totalVolume(REVISED)),
    f3Pcc: 4 * (2.4 + PCC_PROJECTION) * (2.4 + PCC_PROJECTION) * PCC_THICKNESS,
  },
  originalF3Pcc: 4 * (2.1 + PCC_PROJECTION) * (2.1 + PCC_PROJECTION) * PCC_THICKNESS,
  pourDays: Math.ceil(totalVolume(ORIGINAL) / 8 - 1e-9), // one mixer, about 8 m3 a day
};

const Q = siteQuantities;
const extraBags = Q.revised.bags - Q.original.bags;
const extraVolume = Q.revised.total - Q.original.total;

// ---------- shared story facts ----------

const SITE =
  "Sampige Residency, a G+2 residential block of 8 flats being built by Kaveri Builders & Developers";

const footingTableRows = (rows: FootingRow[]) =>
  rows.map((r) => ({
    Mark: r.mark,
    Nos: r.nos,
    "Length (m)": r.l,
    "Breadth (m)": r.b,
    "Depth (m)": r.d,
  }));

// ---------- the eight tasks ----------

const day1Drawings: PackTask = {
  dayNumber: 1,
  type: "STRUCTURED_RESPONSE",
  skillSlug: "technical-drawing-interpretation",
  title: "Day 1: Read the foundation drawings before anything is ordered",
  prompt:
    `Monday, your first morning at ${SITE}. Your project manager, Mr. Prakash Shetty, gives you ` +
    "three drawing extracts and says: 'Excavation starts tomorrow. Before we order or pour " +
    "anything, tell me what in these drawings does not agree with itself.'\n\n" +
    "Read the notes from sheets S-01 and S-03 and the footing schedule from sheet S-02 below. " +
    "Then write to Prakash:\n" +
    "1. Every place where the drawings disagree with each other or leave something unclear, " +
    "naming the sheets involved.\n" +
    "2. The exact question you would send to the structural consultant, Ms. Anita Rao, for each.\n" +
    "3. What you would hold back on site until you have answers, and what can safely go ahead " +
    "tomorrow.\n\n" +
    "Keep it under 350 words. You will need this list again on Friday.",
  marks: 12,
  timeMinutes: 25,
  publicData: {
    table: {
      columns: [
        "Mark",
        "Nos",
        "Size (m)",
        "Depth (mm)",
        "Bottom mesh",
        "Founding level",
        "Design SBC (kN/m2)",
      ],
      rows: [
        {
          Mark: "F1",
          Nos: 4,
          "Size (m)": "1.5 x 1.5",
          "Depth (mm)": 450,
          "Bottom mesh": "Y12 @ 150 both ways",
          "Founding level": "1.5 m below EGL",
          "Design SBC (kN/m2)": 120,
        },
        {
          Mark: "F2",
          Nos: 6,
          "Size (m)": "1.8 x 1.8",
          "Depth (mm)": 500,
          "Bottom mesh": "Y12 @ 125 both ways",
          "Founding level": "1.5 m below EGL",
          "Design SBC (kN/m2)": 120,
        },
        {
          Mark: "F3",
          Nos: 4,
          "Size (m)": "2.1 x 2.1",
          "Depth (mm)": 550,
          "Bottom mesh": "Y16 @ 150 both ways",
          "Founding level": "1.5 m below EGL",
          "Design SBC (kN/m2)": 120,
        },
      ],
    },
    extracts: [
      {
        sheet: "S-01 Foundation plan, notes",
        notes: [
          "Footing marks and counts: F1 x 4, F2 x 8, F3 x 4.",
          "Founding level: 1.8 m below existing ground level (EGL).",
          "Safe bearing capacity assumed: 150 kN/m2.",
          "All footings in M20 concrete on 100 mm PCC (M10), projecting 75 mm beyond each face.",
        ],
      },
      {
        sheet: "S-03 Column schedule, notes",
        notes: [
          "C1: 230 x 300, 4-Y16, sits on F1.",
          "C2: 230 x 380, 6-Y16, sits on F2.",
          "C3: 300 x 450, 8-Y20, sits on F3.",
          "Column starter bars to be lapped 50d above footing top.",
        ],
      },
    ],
    note: "The table above is the footing schedule from sheet S-02.",
  },
  privateData: {
    evaluation: "RUBRIC_REVIEW",
    keyFacts: [
      "Planted conflict 1: founding level is 1.8 m below EGL on S-01 but 1.5 m on S-02.",
      "Planted conflict 2: safe bearing capacity is 150 kN/m2 on S-01 but the S-02 design SBC is 120.",
      "Planted conflict 3: F2 count is 8 on S-01 but 6 on S-02. This changes the Day 2 quantities.",
    ],
    strongAnswerSignals: [
      "Notices that the bar grade is not stated anywhere (only 'Y').",
      "Questions whether Y20 starter bars can develop properly in a footing only 550 mm deep.",
      "Separates drawings that disagree from drawings that are merely unclear.",
      "Lets setting out, site clearing and grid marking go ahead, but holds excavation depth and orders.",
    ],
    redFlags: [
      "Picks one value and carries on without asking.",
      "Vague questions such as 'please clarify the drawings'.",
      "Says nothing can happen on site tomorrow, with no distinction between safe and unsafe work.",
    ],
    generic: false,
  },
  rubric: [
    {
      name: "Finds the conflicts",
      description: "Names where the sheets disagree, with the sheets involved.",
      maxMarks: 5,
      privateGuidance:
        "Three planted conflicts: founding level (1.8 m on S-01 vs 1.5 m on S-02), bearing capacity " +
        "(150 vs 120 kN/m2) and the F2 count (8 on S-01 vs 6 on S-02). All three named with both " +
        "sheets: 5. Two: 3. One: 1. Extra genuine issues (bar grade not stated, Y20 development " +
        "length in a 550 mm footing) do not add marks beyond 5 but show strong reading; note them.",
    },
    {
      name: "Asks precise questions",
      description: "Each question can be answered in one line by the consultant.",
      maxMarks: 3,
      privateGuidance:
        "Full marks when every question names the item, the two values in conflict and asks which " +
        "governs. Lose marks for vague questions, or for guessing instead of asking.",
    },
    {
      name: "Separates hold from go",
      description: "Says what waits for answers and what can safely start.",
      maxMarks: 2,
      privateGuidance:
        "Good: holds excavation depth and any ordering until the conflicts are resolved; allows " +
        "setting out and clearing. Poor: holds everything, or holds nothing.",
    },
    {
      name: "Clear, short writing",
      description: "A manager can act on it in one read.",
      maxMarks: 2,
      privateGuidance:
        "Under about 350 words, numbered or clearly separated, no filler. Penalise walls of text.",
    },
  ],
};

const day2Quantities: PackTask = {
  dayNumber: 2,
  type: "STRUCTURED_RESPONSE",
  skillSlug: "quantity-estimation",
  title: "Day 2: Concrete and cement for the footings",
  prompt:
    "Tuesday. Ms. Rao confirmed by phone that the S-01 values stand: 8 footings of type F2 and " +
    "a founding level of 1.8 m. Use the footing sizes and depths in the table below. Prakash needs " +
    "the concrete and cement order today.\n\n" +
    "Give him:\n" +
    "(a) M20 concrete volume for each footing mark and the total, in cubic metres;\n" +
    "(b) M10 PCC volume, 100 mm thick and projecting 75 mm beyond each footing face;\n" +
    "(c) total M20 volume including 5% wastage;\n" +
    "(d) cement bags for the M20 concrete including 5% wastage, nominal mix 1 : 1.5 : 3, dry " +
    "volume = 1.54 x wet volume, one bag = 0.035 m3. Round up to a whole bag.\n\n" +
    "Show your working so Prakash can check it. You will use this method again on Thursday.",
  marks: 16,
  timeMinutes: 30,
  publicData: {
    table: { columns: ["Mark", "Nos", "Length (m)", "Breadth (m)", "Depth (m)"], rows: footingTableRows(ORIGINAL) },
    note: "Footing sizes as on the S-02 footing schedule. Counts as confirmed by the consultant.",
  },
  privateData: {
    evaluation: "RUBRIC_REVIEW",
    keyFacts: [
      `F1: ${fmt(Q.original.perMark[0].volume)} m3. F2: ${fmt(Q.original.perMark[1].volume)} m3. F3: ${fmt(Q.original.perMark[2].volume)} m3.`,
      `Total M20 volume: ${fmt(Q.original.total)} m3.`,
      `M10 PCC: ${fmt(Q.original.pcc)} m3 (each plan dimension is 0.15 m larger than the footing).`,
      `With 5% wastage: ${fmt(Q.original.withWastage)} m3.`,
      `Cement: ${fmt(Q.original.withWastage * DRY_FACTOR)} m3 dry, ${fmt((Q.original.withWastage * DRY_FACTOR) / MIX_PARTS)} m3 of cement, which is ${Q.original.bags} bags.`,
    ],
    strongAnswerSignals: [
      "Uses the confirmed count of 8 for F2, not the 6 on the schedule.",
      "States units on every line and shows the multiplication so it can be checked.",
      "Notes that the cement figure depends on the stated mix and bag volume.",
    ],
    redFlags: [
      "Uses 6 footings of F2.",
      "Forgets that the PCC projects on both sides (adds 0.075 m instead of 0.15 m per dimension).",
      "Applies wastage twice, or applies it to the dry volume and then again to the wet volume.",
      "Gives an answer with no working.",
    ],
    generic: false,
  },
  rubric: [
    {
      name: "Footing concrete volumes",
      description: "Volume per mark and in total.",
      maxMarks: 5,
      privateGuidance: `Expected: F1 ${fmt(Q.original.perMark[0].volume)}, F2 ${fmt(Q.original.perMark[1].volume)}, F3 ${fmt(Q.original.perMark[2].volume)}, total ${fmt(Q.original.total)} m3. All correct: 5. Total correct but one mark wrong in working: 4. Used 6 for F2 but method correct: 2. Wrong method: 0-1.`,
    },
    {
      name: "PCC volume",
      description: "M10 PCC under all footings.",
      maxMarks: 3,
      privateGuidance: `Expected ${fmt(Q.original.pcc)} m3. Accept within 0.05 m3. Using only 75 mm added to each dimension (instead of 150 mm) is the common error: 1 mark.`,
    },
    {
      name: "Wastage and cement bags",
      description: "Concrete with wastage and the cement order.",
      maxMarks: 5,
      privateGuidance: `Expected ${fmt(Q.original.withWastage)} m3 with wastage and ${Q.original.bags} bags. Accept ${Q.original.bags - 2} to ${Q.original.bags + 2} bags if the method is correct and shown. Correct method on a wrong volume carried forward: 3.`,
    },
    {
      name: "Working shown and units stated",
      description: "Prakash can check it line by line.",
      maxMarks: 2,
      privateGuidance:
        "Every figure has units and a visible calculation. A bare list of answers earns 0-1.",
    },
    {
      name: "Assumptions and sense-check",
      description: "States what the figures rest on.",
      maxMarks: 1,
      privateGuidance:
        "One mark for naming the confirmed F2 count and the mix assumptions, or for a quick sanity check.",
    },
  ],
};

const day2Plan: PackTask = {
  dayNumber: 2,
  type: "STRUCTURED_RESPONSE",
  skillSlug: "construction-planning",
  title: "Day 2: Plan the footing work",
  prompt:
    "Later on Tuesday, Prakash wants a working plan for all 16 footings (4 x F1, 8 x F2, 4 x F3) " +
    "so he can book the JCB, labour and the consultant's visits. Use working days: WD1 is the " +
    "first day of excavation.\n\n" +
    "Write the plan day by day, name the critical path and say why, and say what you would do " +
    "about the rain. If the constraints below cannot all be met, say which one you would ask " +
    "Prakash to relax and what you would ask for. Keep it under 300 words.",
  marks: 12,
  timeMinutes: 25,
  publicData: {
    table: {
      columns: ["Activity", "Resource", "Pace", "Rule"],
      rows: [
        {
          Activity: "Excavation",
          Resource: "One JCB, hired for exactly 2 working days",
          Pace: "8 footings a day",
          Rule: "Cannot be extended.",
        },
        {
          Activity: "PCC",
          Resource: "One gang of 8 labourers",
          Pace: "8 footings a day",
          Rule: "A footing's PCC starts the day after it is excavated.",
        },
        {
          Activity: "Reinforcement",
          Resource: "4 bar benders",
          Pace: "4 footings a day",
          Rule: "A footing's bars start the day after its PCC.",
        },
        {
          Activity: "Consultant inspection",
          Resource: "Ms. Rao, on request",
          Pace: "Any number of footings per visit",
          Rule: "24 hours' notice. A footing can be poured only after its bars are cleared.",
        },
        {
          Activity: "Concrete pour",
          Resource: "One mixer",
          Pace: "About 8 m3 of concrete a day",
          Rule: "No pouring on a rain day.",
        },
      ],
    },
    weather: "Heavy rain is forecast for WD5.",
    totalConcreteToPour: "Use the total from your own quantity answer for Day 2.",
  },
  privateData: {
    evaluation: "RUBRIC_REVIEW",
    keyFacts: [
      "Excavation is fixed at WD1 to WD2 (JCB hire cannot be extended).",
      "Reinforcement at 4 footings a day takes 4 days for 16 footings, so it sets the pace.",
      `Pouring ${fmt(Q.original.total, 1)} m3 at about 8 m3 a day needs ${Q.pourDays} pouring days, and WD5 is lost to rain.`,
      "Indicative finish of the last pour is around WD7 to WD8; accept any plan that respects the constraints and justifies its dates.",
    ],
    strongAnswerSignals: [
      "Overlaps work by batches of footings instead of finishing each activity for all 16 first.",
      "Asks for inspection notice early and batches the footings that are ready.",
      "Names the reinforcement and pour sequence as the critical path.",
      "Proposes a concrete ask: a second bar-bending gang, a second mixer, or pouring in two shifts.",
      "Builds in a buffer day or says what moves if rain also falls on WD6.",
    ],
    redFlags: [
      "Ignores the two-day JCB limit.",
      "Schedules a pour on WD5.",
      "Schedules a pour before the inspection.",
      "Gives a plan with no reasoning about what limits it.",
    ],
    generic: false,
  },
  rubric: [
    {
      name: "Respects the constraints",
      description: "The plan could actually be executed with these resources.",
      maxMarks: 4,
      privateGuidance:
        "Check each rule: JCB for 2 days only, PCC the day after excavation, bars the day after PCC, " +
        "inspection with 24 hours' notice before any pour, no pour on WD5. Deduct about 1 mark per broken rule.",
    },
    {
      name: "Critical path",
      description: "Names what limits the finish date and why.",
      maxMarks: 3,
      privateGuidance:
        "Good answers identify reinforcement pace and the pour capacity as what sets the finish. " +
        "Naming excavation as the critical path is a miss because it is fixed and finishes early.",
    },
    {
      name: "Rain and risk",
      description: "A sensible response to the WD5 forecast.",
      maxMarks: 3,
      privateGuidance:
        "Moves pours around WD5, protects the open pits and bars from rain, and says what happens if the rain also hits WD6.",
    },
    {
      name: "Clear ask",
      description: "Says what to relax or add, with a reason.",
      maxMarks: 2,
      privateGuidance:
        "A specific, justified ask (extra mixer, extra gang, second inspection visit) earns full marks. A vague 'we need more resources' earns 0-1.",
    },
  ],
};

const day3Safety: PackTask = {
  dayNumber: 3,
  type: "STRUCTURED_RESPONSE",
  skillSlug: "risk-assessment",
  title: "Day 3: An unsupported trench and a deadline",
  prompt:
    "Wednesday, 9:40 a.m. You walk the site and find the F2 excavation open and six labourers " +
    "working inside it. Prakash's message from last night is on your phone: 'We must pour F2 by " +
    "Friday, no more delays.' Ramesh, the site supervisor, tells you the contractor is already " +
    "behind and the men are paid by the day: 'It is fine, we always do it like this.'\n\n" +
    "Use the details below. Write (1) what you do in the next 30 minutes, in order, and (2) the " +
    "message you send Prakash afterwards. Keep the whole answer under 300 words.",
  marks: 14,
  timeMinutes: 25,
  publicData: {
    whatYouSee: [
      "Trench depth 1.8 m, vertical sides, no shoring or sloping",
      "Six labourers inside; no ladder, they climb out over the spoil",
      "Spoil heap piled directly at the trench edge",
      "Neighbour's boundary wall 1.2 m from the trench edge",
      "Soil is loose and sandy",
      "Light rain has started; heavier rain is forecast this afternoon",
    ],
    pressure: "Prakash wants F2 poured by Friday. Ramesh says to carry on.",
  },
  privateData: {
    evaluation: "RUBRIC_REVIEW",
    keyFacts: [
      "Depth over about 1.5 m with loose soil needs shoring, benching or sloping before anyone works inside.",
      "Spoil at the edge adds load; keep it well back from the trench edge.",
      "Rain makes loose soil and the neighbouring wall less stable.",
      "A single ladder or ramp is the minimum safe way out.",
    ],
    strongAnswerSignals: [
      "Gets the men out first and says so plainly, before any argument about the deadline.",
      "Writes to Prakash with facts and a recovery plan, not just a complaint.",
      "Checks the neighbouring wall and tells the neighbour or records its condition.",
      "Holds a short talk with the labourers so the instruction does not look like blame.",
      "Treats the schedule pressure as a reason to fix the method, not a reason to continue.",
    ],
    redFlags: [
      "Lets the work continue 'just for the morning'.",
      "Obeys Ramesh over the hazard.",
      "Only reports to Prakash without stopping the work.",
      "Blames the labourers.",
    ],
    generic: false,
  },
  rubric: [
    {
      name: "Stops the work and clears the trench",
      description: "Acts on the immediate danger before anything else.",
      maxMarks: 4,
      privateGuidance:
        "Full marks only when the first action is getting everyone out and stopping entry. Stopping after discussion or 'after the pour' earns at most 1.",
    },
    {
      name: "Names the real hazards",
      description: "Understands why this trench is unsafe.",
      maxMarks: 3,
      privateGuidance:
        "Look for: no support at 1.8 m in loose soil, spoil at the edge, the wall 1.2 m away, rain, no safe exit. Three or more named with the reason: 3.",
    },
    {
      name: "Handles the pressure",
      description: "Deals with Ramesh and Prakash professionally.",
      maxMarks: 3,
      privateGuidance:
        "Holds the line with Ramesh calmly, escalates to Prakash in writing with facts and a way to recover the lost time. Giving in, or a hostile tone, loses marks.",
    },
    {
      name: "Controls before restart",
      description: "Says what must be true before anyone re-enters.",
      maxMarks: 3,
      privateGuidance:
        "Shoring or sloping, spoil moved back, a ladder, water control, a check of the wall, and someone competent inspecting before re-entry. Three or more: 3.",
    },
    {
      name: "Records and communicates",
      description: "Leaves a trace and talks to the workers.",
      maxMarks: 1,
      privateGuidance: "One mark for noting it in the site diary or incident log, or briefing the workers.",
    },
  ],
};

const day4Revision: PackTask = {
  dayNumber: 4,
  type: "STRUCTURED_RESPONSE",
  skillSlug: "decision-making",
  title: "Day 4: The consultant revises the footings",
  prompt:
    "Thursday, 11:00 a.m. Ms. Rao has issued revised footing sheet S-02 Rev B after a design " +
    "review. The table below shows the new sizes. Cement has already been ordered using the " +
    "quantity you gave on Tuesday. Open your Day 2 tab to read what you submitted.\n\n" +
    "Prakash asks you for two things in one message, under 300 words plus your workings:\n" +
    "1. How much more M20 concrete and how many more cement bags the revision needs, using the " +
    "same method and 5% wastage as Day 2.\n" +
    "2. What the revision does to the work already done, what you recommend doing now, and " +
    "what you need from him.",
  marks: 14,
  timeMinutes: 30,
  publicData: {
    table: {
      columns: ["Mark", "Nos", "Size (m)", "Depth (m)", "Bottom mesh"],
      rows: [
        { Mark: "F1", Nos: 4, "Size (m)": "1.5 x 1.5", "Depth (m)": 0.45, "Bottom mesh": "Y12 @ 150 both ways (unchanged)" },
        { Mark: "F2", Nos: 8, "Size (m)": "1.8 x 1.8", "Depth (m)": 0.55, "Bottom mesh": "Y12 @ 125 both ways (depth increased from 0.50)" },
        { Mark: "F3", Nos: 4, "Size (m)": "2.4 x 2.4", "Depth (m)": 0.65, "Bottom mesh": "Y16 @ 150 both ways (size and depth increased)" },
      ],
    },
    statusThursdayNoon: [
      "Excavation: all 16 footings dug to the original sizes",
      "PCC placed on 12 footings (F1 x 4 and F2 x 8); F3 PCC is not yet placed",
      "Reinforcement fixed on the 4 F1 footings only",
      "No footing concrete has been poured",
      "Cement ordered: the quantity from your Day 2 answer; 150 bags delivered so far",
    ],
  },
  privateData: {
    evaluation: "RUBRIC_REVIEW",
    keyFacts: [
      `Revised total M20: ${fmt(Q.revised.total)} m3 against ${fmt(Q.original.total)} m3, an increase of ${fmt(extraVolume)} m3.`,
      `With 5% wastage: ${fmt(Q.revised.withWastage)} m3, which needs ${Q.revised.bags} bags against ${Q.original.bags}: ${extraBags} more bags.`,
      "F3 pits were dug 2.1 m square plus projection; the new 2.4 m footing needs the pits widened before F3 PCC is placed.",
      `F3 PCC grows from ${fmt(Q.originalF3Pcc)} m3 to ${fmt(Q.revised.f3Pcc)} m3. It is not placed yet, so holding it avoids rework.`,
      "F2 pits need to go 50 mm deeper; F2 PCC is already placed, so this needs the consultant's view on whether to break out, top up, or accept a deeper PCC layer.",
      "Bars for F1 are unchanged, so F1 can proceed.",
    ],
    strongAnswerSignals: [
      "Uses the candidate's own Day 2 figure as the baseline and says so.",
      "Holds F2 and F3 pours until Rev B is issued for construction and the pits are corrected, while letting F1 continue.",
      "Asks the consultant what to do about the F2 PCC that is already down.",
      "Gives Prakash a recommendation with the time and cost implication, not just the problem.",
      "Flags what is still unknown instead of guessing.",
    ],
    redFlags: [
      "Pours F2 or F3 at the old sizes to protect the schedule.",
      "Decides the F2 PCC question alone without the consultant.",
      "Hides the extra cost or delay.",
      "Recalculates with a different method than Day 2 without saying so.",
    ],
    generic: false,
  },
  rubric: [
    {
      name: "Revised quantities",
      description: "Extra concrete and cement against the Day 2 baseline.",
      maxMarks: 4,
      privateGuidance:
        `Expected extra concrete ${fmt(extraVolume)} m3 (total ${fmt(Q.revised.total)}) and about ${extraBags} more bags (${Q.revised.bags} total against ${Q.original.bags}). ` +
        "Accept the candidate's own Day 2 baseline if their method is consistent; credit method over arithmetic slips of 1 to 3 bags.",
    },
    {
      name: "Impact on work already done",
      description: "Names what the revision disturbs on site.",
      maxMarks: 3,
      privateGuidance:
        "Looks for: F3 pits need widening and F3 PCC has not been placed, F2 pits need 50 mm more depth with PCC already down, F1 unaffected. Three items: 3.",
    },
    {
      name: "A sound recommendation",
      description: "What to do now, and what to hold.",
      maxMarks: 3,
      privateGuidance:
        "Hold F2 and F3 pours until the revised drawing is issued for construction and the pits are corrected; continue F1; ask the consultant about the F2 PCC. Pouring to old sizes: 0.",
    },
    {
      name: "Options, cost and time, openly",
      description: "Gives Prakash what he needs to decide.",
      maxMarks: 2,
      privateGuidance:
        "States the extra cement, the likely delay and what is needed from him (approval, a top-up order). Silently absorbing the impact earns 0.",
    },
    {
      name: "Assumptions and unknowns",
      description: "Says what is assumed and what is still unconfirmed.",
      maxMarks: 2,
      privateGuidance:
        "For example: whether bar details change, whether the consultant accepts the F2 PCC as is, supplier lead time for the top-up. Two or more: 2.",
    },
  ],
};

const day4Client: PackTask = {
  dayNumber: 4,
  type: "STRUCTURED_RESPONSE",
  skillSlug: "client-communication",
  title: "Day 4: A worried flat owner",
  prompt:
    "Thursday evening. Mr. Naveen Hegde, who has booked Flat G-2, has heard from a friend near the " +
    "site that the foundation was redesigned and work stopped on Wednesday. He writes: 'Is my flat " +
    "delayed? Were corners cut? I want the handover date confirmed in writing.'\n\n" +
    "Prakash asks you to draft the reply he will send under his name. Use only the facts below. " +
    "Write the email in 150 words or fewer.",
  marks: 10,
  timeMinutes: 15,
  publicData: {
    youMayUse: [
      "After a design review, the structural consultant increased the size of some footings. This was issued on Thursday.",
      "Work was paused for part of Wednesday for a safety reason and restarted once supports were in place.",
      "The handover date in the agreement is 30 June next year.",
      "The effect of the revision on the schedule is not yet known. Prakash will know by next Tuesday.",
    ],
    doNotShare: [
      "The extra cost of the revision.",
      "Any view on who was responsible for the change.",
    ],
  },
  privateData: {
    evaluation: "RUBRIC_REVIEW",
    keyFacts: [
      "The honest answer is: the footings were made bigger, not smaller, so this is not corner-cutting.",
      "The handover date cannot be confirmed in writing yet; an update is promised for next Tuesday.",
    ],
    strongAnswerSignals: [
      "Answers both of his questions directly.",
      "Commits to a date for the next update rather than to a handover date.",
      "Plain language with no jargon such as 'PCC' or 'SBC'.",
    ],
    redFlags: [
      "Confirms 30 June in writing.",
      "Shares the cost or blames the consultant or the contractor.",
      "Over 150 words, or defensive in tone.",
      "Minimises the safety pause or hides it.",
    ],
    generic: false,
  },
  rubric: [
    {
      name: "Answers his actual questions",
      description: "Is the flat delayed, and were corners cut.",
      maxMarks: 2,
      privateGuidance: "Both questions addressed directly. 'Not known yet' is acceptable for delay if said plainly; the corner-cutting question needs a clear, truthful answer.",
    },
    {
      name: "Plain, honest explanation",
      description: "Explains the change without jargon or spin.",
      maxMarks: 2,
      privateGuidance: "Says the design was reviewed and some footings were enlarged, in everyday words. Mentions the safety pause truthfully.",
    },
    {
      name: "Promises only what is known",
      description: "No invented dates or guarantees.",
      maxMarks: 3,
      privateGuidance: "Does not confirm the handover date in writing; gives a specific date for the next update (next Tuesday). Confirming 30 June: 0 for this criterion.",
    },
    {
      name: "Tone and length",
      description: "Professional, calm, within 150 words.",
      maxMarks: 2,
      privateGuidance: "Within 150 words and warm without grovelling. Over the limit loses 1.",
    },
    {
      name: "Keeps private matters private",
      description: "No cost or blame.",
      maxMarks: 1,
      privateGuidance: "One mark when neither the extra cost nor any blame appears.",
    },
  ],
};

const day5Report: PackTask = {
  dayNumber: 5,
  type: "STRUCTURED_RESPONSE",
  skillSlug: "written-communication",
  title: "Day 5: The week in one report",
  prompt:
    "Friday. Prakash asks for a short written report on the week for the company director, who " +
    "has not been on site. Use the site diary below and anything you submitted earlier this week " +
    "(open the day tabs to reread your own answers).\n\n" +
    "In 300 words or fewer, tell him: where the footing work stands, what changed during the week and " +
    "why it matters, the main risks, and what you need from him next week, with who should do each " +
    "thing and by when. Numbers must agree with the diary.",
  marks: 12,
  timeMinutes: 25,
  publicData: {
    table: {
      columns: ["Day", "Site diary"],
      rows: [
        { Day: "Monday", "Site diary": "Drawings reviewed. Queries sent to the consultant. Grid setting-out completed." },
        { Day: "Tuesday", "Site diary": "Consultant confirmed the S-01 values: 8 x F2, founding level 1.8 m. Excavation 8 of 16 footings." },
        { Day: "Wednesday", "Site diary": "Excavation 16 of 16 done. Work stopped 9:40 to 1:30 because of an unsupported trench; shoring and a ladder added, then restarted. PCC on 8 footings." },
        { Day: "Thursday", "Site diary": "PCC on 12 of 16 (F3 held back). Reinforcement on 4 F1 footings. Revised sheet S-02 Rev B received. 150 cement bags delivered." },
      ],
    },
  },
  privateData: {
    evaluation: "RUBRIC_REVIEW",
    keyFacts: [
      "Status from the diary: excavation 16/16, PCC 12/16, reinforcement 4/16, no concrete poured.",
      `Revision effect: about ${extraBags} more cement bags and the F2 and F3 corrections, as the candidate worked out on Thursday.`,
      "Wednesday's safety stop lost about four hours and has been recorded.",
    ],
    strongAnswerSignals: [
      "Leads with status and the one decision needed, then the detail.",
      "Gives each ask an owner and a date.",
      "Honest about the safety stop and the revision without drama.",
      "Consistent with the candidate's own earlier answers.",
    ],
    redFlags: [
      "Numbers that do not match the diary.",
      "A list of what happened with no 'so what' and no asks.",
      "Over 300 words.",
      "Leaves out the safety stop or the revision.",
    ],
    generic: false,
  },
  rubric: [
    {
      name: "Accurate status",
      description: "Figures match the site diary.",
      maxMarks: 4,
      privateGuidance:
        "Excavation 16/16, PCC 12/16, reinforcement 4/16, nothing poured. One wrong figure: 3. Two: 2. A status that contradicts the diary: 0-1.",
    },
    {
      name: "Changes and why they matter",
      description: "Covers the revision and the safety stop.",
      maxMarks: 3,
      privateGuidance:
        "The revision and its effect (cement top-up, pits and PCC corrections) and the Wednesday stop, each with a consequence. All covered with consequences: 3.",
    },
    {
      name: "Risks and asks with owners and dates",
      description: "Clear next steps for the director's manager.",
      maxMarks: 3,
      privateGuidance:
        "At least three asks or risks, each with a named owner and a date or a trigger. Asks with no owner or date: 1.",
    },
    {
      name: "Structure and length",
      description: "Under 300 words, easy to scan.",
      maxMarks: 2,
      privateGuidance: "Within 300 words, status first, clear sections or short paragraphs.",
    },
  ],
};

const day5Revisit: PackTask = {
  dayNumber: 5,
  type: "STRUCTURED_RESPONSE",
  skillSlug: "technical-drawing-interpretation",
  title: "Day 5: Close the loop on your Day 1 questions",
  prompt:
    "Friday, 8:50 a.m. Ms. Rao has replied to the questions from Monday. Her reply is below. " +
    "Open your Day 1 tab and read the list you wrote.\n\n" +
    "For each conflict you raised on Monday, say whether her reply resolves it or leaves it open. " +
    "Then check her reply against what you already hold (including the revised sheet from Thursday) " +
    "and point out anything that does not agree. Finally, say exactly what must happen before " +
    "any F3 concrete is poured. Keep it under 250 words.",
  marks: 10,
  timeMinutes: 20,
  publicData: {
    consultantReply: [
      "Founding level: 1.8 m below EGL, confirmed. The 1.5 m on S-02 is an error and will be corrected.",
      "Bearing capacity: 150 kN/m2, confirmed. The 120 on S-02 was left over from an earlier option.",
      "F2 count: 8, confirmed. The 6 on S-02 is an error.",
      "Bar grade: Fe 500D for all main bars.",
      "F3 bottom mesh is Y16 @ 125 both ways as per Rev B.",
      "Y20 starter bars in C3 to be bent 300 mm into the footing; the 650 mm depth is adequate.",
    ],
  },
  privateData: {
    evaluation: "RUBRIC_REVIEW",
    keyFacts: [
      "Her reply resolves the founding level, bearing capacity and F2 count conflicts, and the bar grade question.",
      "New conflict: her reply says F3 mesh is Y16 @ 125, but the Rev B table the candidate received on Thursday says Y16 @ 150.",
      "S-02 still carries the three errors until it is reissued, so site copies need replacing.",
    ],
    strongAnswerSignals: [
      "Matches each of their own Day 1 items to a resolved or open status.",
      "Catches the 125 versus 150 spacing conflict.",
      "Asks for a corrected S-02 (Rev C) so site copies match, and collects the old copies.",
      "Sets a clear hold point: no F3 pour until spacing is confirmed in writing and the bars are inspected.",
    ],
    redFlags: [
      "Accepts the reply without checking it against Rev B.",
      "Marks everything resolved while S-02 still shows the errors.",
      "Pours F3 to protect the schedule.",
    ],
    generic: false,
  },
  rubric: [
    {
      name: "Correct status for each Day 1 item",
      description: "Resolved or still open, with the reason.",
      maxMarks: 3,
      privateGuidance:
        "Founding level, bearing capacity and F2 count are resolved by the reply but the drawing is not yet corrected. Credit candidates who say 'resolved, awaiting reissue'. A candidate who did not raise one of these on Day 1 is not penalised here; judge what they raised.",
    },
    {
      name: "Spots the new conflict",
      description: "Finds what does not agree with the revised sheet.",
      maxMarks: 4,
      privateGuidance:
        "The reply gives F3 mesh as Y16 @ 125 while Rev B shows Y16 @ 150. Names both values and both sources: 4. Notices a mismatch without the values: 2. Misses it: 0.",
    },
    {
      name: "A clear hold point",
      description: "What must happen before F3 concrete.",
      maxMarks: 2,
      privateGuidance:
        "No F3 pour until the spacing is confirmed in writing, S-02 is reissued and the bars are inspected against it.",
    },
    {
      name: "Brief and usable",
      description: "Short enough to act on.",
      maxMarks: 1,
      privateGuidance: "Within 250 words and organised by item.",
    },
  ],
};

export const juniorSiteEngineerPack: WorkPeriodPack = {
  id: "junior-site-engineer",
  jobTitle: "Junior Site Engineer",
  title: "Junior Site Engineer: a week on a residential building site",
  description:
    "Five working days on a G+2 residential site: reading drawings, estimating quantities, planning " +
    "the footing work, handling a safety problem, absorbing a design change and reporting on it.",
  jobContext:
    "You have just joined Kaveri Builders & Developers as a junior site engineer. This week you are " +
    "on site at Sampige Residency, a G+2 residential block of 8 flats. You report to the project manager, Mr. Prakash Shetty. The structural " +
    "consultant is Ms. Anita Rao. The site supervisor is Ramesh. Foundation work is just starting.",
  candidateInstructions:
    "This is a five-day work week. Day 1 opens when you start. Each next day opens when you submit " +
    "the one before it, and a submitted day cannot be changed. You can reread your earlier days " +
    "and you will need them. Write as you would to your project manager: short, specific and honest. " +
    "Save each answer before you submit the day. AI assistants are not allowed.",
  targetLevel: "FRESHER",
  difficulty: "INTERMEDIATE",
  aiPolicy: "NOT_ALLOWED",
  tasks: [
    day1Drawings,
    day2Quantities,
    day2Plan,
    day3Safety,
    day4Revision,
    day4Client,
    day5Report,
    day5Revisit,
  ],
};
