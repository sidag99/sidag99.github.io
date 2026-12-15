// Pure logic for the playground: no DOM access, so everything here is testable in Node.

/* ---------- Request simulator ---------- */

export const PROCESSING_MS = 40;

export function requestModel(count, latency, strategy = 'sequential') {
  const duration = latency + PROCESSING_MS, baseline = count * duration;
  const requests = strategy === 'batch'
    ? [{ start: 0, duration: latency + count * PROCESSING_MS }]
    : Array.from({ length: count }, (_, i) => ({ start: (strategy === 'parallel' ? Math.floor(i / 3) : i) * duration, duration }));
  return { baseline, total: Math.max(...requests.map(r => r.start + r.duration)), requests };
}

/* ---------- Code Mode on toy data ---------- */

export const CODE_QUESTIONS = [
  {
    label: 'What happened to order 12345?',
    label_de: 'Was ist mit Bestellung 12345 passiert?',
    raw: ['orders', 'users', 'shipments'],
    lookup: true, // a plain agent can fetch the three records directly, so compare against those
    code:
`const o = await tools.orders.get({ id: 12345 })
const u = await tools.users.get({ id: o.customer_id })
const s = await tools.shipments.find({ order: o.id })
return { status: s.status, eta: s.eta, customer: u.name }`
  },
  {
    label: 'How many shipments are delayed?',
    label_de: 'Wie viele Sendungen sind verspätet?',
    raw: ['shipments'],
    code:
`const all = await tools.shipments.list()
const late = all.filter(s => s.status === "delayed")
return { delayed: late.length, of: all.length }`
  },
  {
    label: 'Who are our top 3 customers?',
    label_de: 'Wer sind unsere drei besten Kunden?',
    raw: ['orders', 'users'],
    code:
`const orders = await tools.orders.list()
const spend = {}
for (const o of orders) spend[o.customer_id] = (spend[o.customer_id] ?? 0) + o.total_eur
const top = Object.entries(spend).sort((a, b) => b[1] - a[1]).slice(0, 3)
return Promise.all(top.map(async ([id, eur]) =>
  ({ name: (await tools.users.get({ id: +id })).name, eur: Math.round(eur) })))`
  }
];

const FIRST = ['Anna', 'Ben', 'Clara', 'David', 'Elif', 'Felix', 'Greta', 'Hannah', 'Ivan', 'Jonas', 'Lea', 'Mia', 'Noah', 'Omar', 'Paula', 'Sofia', 'Tim', 'Yusuf'];
const LAST = ['Schmidt', 'Weber', 'Fischer', 'Wagner', 'Becker', 'Hoffmann', 'Koch', 'Richter', 'Klein', 'Wolf', 'Neumann', 'Braun'];
const CITIES = ['Darmstadt', 'Freiburg', 'Frankfurt', 'Mannheim', 'Karlsruhe', 'Stuttgart', 'Mainz'];
const CARRIERS = ['DHL', 'DPD', 'Hermes', 'GLS', 'UPS'];
const PRODUCTS = [['KB-201', 'Mechanical keyboard', 89.9], ['MS-110', 'Wireless mouse', 34.5], ['MN-27Q', '27-inch monitor', 279], ['HB-4P', 'USB-C hub', 42], ['HP-300', 'Headset', 64.99], ['CM-HD', 'Webcam', 59], ['LS-AL', 'Laptop stand', 39.9], ['CB-2M', 'USB-C cable', 12.5]];

// small seeded PRNG so the same size always gives the same data
function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function makeShopData(n) {
  const rand = rng(7);
  const pick = a => a[Math.floor(rand() * a.length)];
  const day = d => new Date(Date.UTC(2026, 8, 1) + d * 864e5).toISOString().slice(0, 10);
  const users = [];
  for (let i = 0; i < Math.max(50, Math.round(n / 5)); i++) {
    const f = pick(FIRST), l = pick(LAST);
    users.push({ id: 1000 + i, name: `${f} ${l}`, email: `${f}.${l}.${i}@example.com`.toLowerCase(), city: pick(CITIES), signed_up: day(-Math.floor(rand() * 900)), newsletter: rand() < 0.4 });
  }
  const orders = [], shipments = [];
  const first = 12345 - Math.floor(n / 2);
  for (let i = 0; i < n; i++) {
    const id = first + i, created = Math.floor(rand() * 50);
    const items = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => {
      const [sku, name, unit_eur] = pick(PRODUCTS);
      return { sku, name, qty: 1 + Math.floor(rand() * 3), unit_eur };
    });
    const customer = pick(users);
    orders.push({ id, customer_id: customer.id, created_at: day(created), payment: 'paid', items, total_eur: Math.round(items.reduce((s, x) => s + x.qty * x.unit_eur, 0) * 100) / 100, ship_to: customer.city });
    const r = rand();
    const status = id === 12345 ? 'delayed' : r < 0.62 ? 'delivered' : r < 0.85 ? 'in_transit' : r < 0.93 ? 'delayed' : 'label_created';
    shipments.push({ id: `SHP-${id}`, order_id: id, carrier: pick(CARRIERS), status, eta: id === 12345 ? '2026-10-19' : day(created + 3 + Math.floor(rand() * 6)), events: [{ at: day(created), event: 'label_created' }, { at: day(created + 1), event: 'picked_up' }] });
  }
  return { users, orders, shipments };
}

export function makeShopTools(d) {
  const orderById = new Map(d.orders.map(o => [o.id, o]));
  const userById = new Map(d.users.map(u => [u.id, u]));
  const shipByOrder = new Map(d.shipments.map(s => [s.order_id, s]));
  return {
    orders: { get: async ({ id }) => orderById.get(id), list: async () => d.orders },
    users: { get: async ({ id }) => userById.get(id), list: async () => d.users },
    shipments: { find: async ({ order }) => shipByOrder.get(order), list: async () => d.shipments }
  };
}

// What plain tool calls would put into the model's context for a question.
// Lookups fetch whole records; questions that need every row fetch whole tables.
export function rawPayload(q, data) {
  if (!q.lookup) return q.raw.map(t => JSON.stringify(data[t]));
  const order = data.orders.find(o => o.id === 12345);
  const user = data.users.find(u => u.id === order.customer_id);
  const shipment = data.shipments.find(x => x.order_id === order.id);
  return [order, user, shipment].map(r => JSON.stringify(r));
}

// Runs one of the fixed scripts above (never visitor input) against the toy tools.
export function runCodeQuestion(q, tools) {
  return new Function('tools', `return (async () => {\n${q.code}\n})()`)(tools);
}

/* ---------- Guided résumé assistant (prepared answers, no language model) ---------- */

// Each topic matches English and German questions; the answer follows the page language.
const answers = [
  {
    keys: /\b(hackathon\w*)\b/i,
    en: 'Siddharth enjoys hackathons: an unfamiliar problem, a new team and a few days to solve it. His team won first place for NCR Corporation’s problem statement at Smart India Hackathon 2020 with a hand-gesture-based ATM PIN entry system. At the Black Forest Hackathon 2026 his team built Code Mode, a sandbox that lets AI agents answer questions without pulling whole tables into the prompt, and placed 5th of 14. In December 2026 his team won Most Innovative Use of AI at HackSTEM for SafeWindow, a safety assistant for wind-farm crews (challenge by Siemens Energy), and placed 3rd in the Robotics Challenge at KA:IGNITE (KIT nova, Karlsruhe) with a robot arm that hands over tools.',
    de: 'Siddharth mag Hackathons: ein unbekanntes Problem, ein neues Team und ein paar Tage Zeit. Beim Smart India Hackathon 2020 gewann sein Team den ersten Platz für die Aufgabe von NCR Corporation, mit einer PIN-Eingabe für Geldautomaten per Handgesten. Beim Black Forest Hackathon 2026 baute sein Team Code Mode, eine Sandbox, mit der KI-Agenten Fragen beantworten, ohne ganze Tabellen in den Prompt zu laden, und belegte Platz 5 von 14. Im Dezember 2026 gewann sein Team bei HackSTEM den Preis „Most Innovative Use of AI“ für SafeWindow, einen Sicherheitsassistenten für Windpark-Teams (Aufgabe von Siemens Energy), und belegte bei KA:IGNITE (KIT nova, Karlsruhe) den 3. Platz in der Robotik-Challenge mit einem Roboterarm, der Werkzeug anreicht.'
  },
  {
    keys: /\b(agent\w*|agentic|mcp|code mode|sandbox|black forest)\b/i,
    en: 'At the Black Forest Hackathon (Oct 2026) Siddharth’s team of five built Code Mode for AnythingMCP, an open-source MCP gateway. Instead of pulling whole tables into the model’s context, the agent writes a short script that runs in an isolated V8 sandbox next to the data, and only the answer goes back. On one query that was 41 bytes instead of 1.69 MB. They placed 5th of 14. Siddharth broke down the challenge, steered the build (much of it written with AI coding agents) and debugged it to a working demo.',
    de: 'Beim Black Forest Hackathon (Okt 2026) hat Siddharths Fünferteam Code Mode für AnythingMCP gebaut, ein Open-Source-MCP-Gateway. Statt ganze Tabellen in den Kontext des Modells zu laden, schreibt der Agent ein kurzes Skript, das in einer isolierten V8-Sandbox direkt bei den Daten läuft; nur die Antwort geht zurück. Bei einer Abfrage waren das 41 Bytes statt 1,69 MB. Das Team wurde Fünfter von 14. Siddharth hat die Aufgabe analysiert, die Umsetzung gesteuert (vieles davon mit KI-Coding-Agenten geschrieben) und sie bis zur funktionierenden Demo debuggt.'
  },
  {
    keys: /\b(robot\w*|roboter\w*|arm|ka:?ignite|ignite|kit|karlsruhe)\b/i,
    en: 'At the KA:IGNITE Hardware Hackathon (KIT nova, Karlsruhe, Dec 2026) Siddharth’s team of four built a robot arm that finds a requested tool on a table, picks it up and hands it over on a voice command, in about 48 hours. They placed 3rd in the Robotics Challenge. He led arm control, voice and the safety layer: the arm moves only while a fresh “safe” signal is present, and AI models only perceive while plain code makes every motion decision.',
    de: 'Beim KA:IGNITE Hardware Hackathon (KIT nova, Karlsruhe, Dez 2026) hat Siddharths Viererteam in rund 48 Stunden einen Roboterarm gebaut, der ein gewünschtes Werkzeug auf dem Tisch findet, greift und auf Sprachbefehl übergibt. Das Team wurde Dritter in der Robotik-Challenge. Er hat Armsteuerung, Sprachsteuerung und die Sicherheitsschicht verantwortet: Der Arm bewegt sich nur, solange ein frisches „sicher“-Signal anliegt, und KI-Modelle nehmen nur wahr, während einfacher Code jede Bewegung entscheidet.'
  },
  {
    keys: /\b(safewindow|safety|sicherheit\w*|siemens|wind\w*|hackstem)\b/i,
    en: 'At HackSTEM (Dec 2026, challenge by Siemens Energy) Siddharth’s team of three won Most Innovative Use of AI with SafeWindow, an assistant that tells wind-farm crews whether a field task can go ahead now, later or not at all. He built its core: a rule engine that checks 7 weather limits at every forecast step and also runs offline on the phone. AI explains the verdict and understands questions; it never makes the safety call. A small version runs in the playground on this page.',
    de: 'Bei HackSTEM (Dez 2026, Aufgabe von Siemens Energy) hat Siddharths Dreierteam mit SafeWindow den Preis „Most Innovative Use of AI“ gewonnen: ein Assistent, der Windpark-Teams sagt, ob eine Außenarbeit jetzt, später oder gar nicht stattfinden kann. Er hat den Kern gebaut: eine Regel-Engine, die bei jedem Prognoseschritt 7 Wettergrenzen prüft und auch offline auf dem Handy läuft. KI erklärt das Ergebnis und versteht Fragen; die Sicherheitsentscheidung trifft sie nie. Eine kleine Version läuft im Experimente-Bereich dieser Seite.'
  },
  {
    keys: /\b(contact|email|e-mail|hire|hiring|job|role|werkstudent\w*|working student|intern\w*|opportunit\w*|available|reach|kontakt\w*|praktik\w*|verfügbar|erreich\w*|bewerb\w*|einstellen|anstellung|stellenangebot\w*)\b/i,
    en: 'He’s looking for a Werkstudent (working student) role or internship in software engineering or AI, and is open to the right full-time role. Email: sidag991@gmail.com · LinkedIn: linkedin.com/in/sidag99. As a Werkstudent he can work up to 20 hours a week during the semester and full-time in semester breaks. For a start date, please ask him directly.',
    de: 'Er sucht eine Werkstudentenstelle oder ein Praktikum in Softwareentwicklung oder KI und ist offen für die passende Vollzeitstelle. E-Mail: sidag991@gmail.com · LinkedIn: linkedin.com/in/sidag99. Als Werkstudent kann er im Semester bis zu 20 Stunden pro Woche arbeiten und in den Semesterferien in Vollzeit. Für einen Starttermin fragen Sie ihn bitte direkt.'
  },
  {
    keys: /\b(ai|openai|azure|generative|llm|prompt\w*|applied|ki|künstlich\w*|generativ\w*|angewandt\w*)\b/i,
    en: 'At Navarambh Software, Siddharth took generative AI features on OpenAI and Azure AI from prompt design to production; they helped win new customers. He now works on applied and agentic AI alongside an MSc in Computer Science (Data Science) at TU Darmstadt. Ask about “Code Mode” for his agent sandbox project.',
    de: 'Bei Navarambh Software hat Siddharth generative KI-Funktionen auf OpenAI und Azure AI vom Prompt-Design bis in die Produktion gebracht; sie haben geholfen, neue Kunden zu gewinnen. Heute beschäftigt er sich neben seinem Master in Informatik (Data Science) an der TU Darmstadt mit angewandter und agentischer KI. Fragen Sie nach „Code Mode“ für sein Sandbox-Projekt für Agenten.'
  },
  {
    keys: /\b(skill|skills|stack|tool|tools|language|languages|java|vue|typescript|react|backend|frontend|fähigkeit\w*|kenntnis\w*|technologie\w*|sprachen?|programmier\w*|werkzeug\w*)\b/i,
    en: 'His core stack is Vue.js, TypeScript, JavaScript and Java, with SQL and Querydsl on the backend. His résumé also lists Python, FastAPI, C++, React, HTML/CSS, Atlassian APIs, OpenAI, Azure AI and local models through Ollama and ONNX Runtime. He speaks English (C1) and is learning German (B1).',
    de: 'Sein Kern-Stack sind Vue.js, TypeScript, JavaScript und Java, im Backend dazu SQL und Querydsl. In seinem Lebenslauf stehen außerdem Python, FastAPI, C++, React, HTML/CSS, Atlassian-APIs, OpenAI, Azure AI und lokale Modelle über Ollama und ONNX Runtime. Er spricht Englisch (C1) und lernt Deutsch (B1).'
  },
  {
    keys: /\b(educat\w*|study|studies|student|university|degree|master\w*|msc|bachelor|studi\w*|universit\w*|hochschule|abschluss|ausbildung)\b/i,
    en: 'Siddharth is doing an MSc in Computer Science with a Data Science focus at Technische Universität Darmstadt (2025 to present). Before that he earned a BE in Computer Engineering at Thapar Institute of Engineering & Technology (2017–2021).',
    de: 'Siddharth macht seinen Master in Informatik mit Schwerpunkt Data Science an der Technischen Universität Darmstadt (seit 2025). Davor hat er einen B.E. in Computer Engineering am Thapar Institute of Engineering & Technology abgeschlossen (2017–2021).'
  },
  {
    keys: /\b(project\w*|printer|ar|experiment\w*|game\w*|hardware|intent|youtube|extension|projekt\w*|drucker|spiel\w*|erweiterung)\b/i,
    en: 'Recent: a tool hand-over robot arm (KA:IGNITE 2026, 3rd place), SafeWindow, a safety assistant for wind-farm crews (HackSTEM 2026, Most Innovative Use of AI), Code Mode, an agent sandbox for AnythingMCP (Black Forest Hackathon 2026), and Intent, a browser extension that ranks YouTube by what you came to do. Earlier: an IoT-connected 3D printer with Raspberry Pi and OctoPi (2021), an autonomous delivery bot with Arduino, ESP8266 and Firebase (2020), and AR Architect, an Android AR app built with Unity and Vuforia (2019).',
    de: 'Aktuell: ein Roboterarm, der Werkzeug anreicht (KA:IGNITE 2026, 3. Platz), SafeWindow, ein Sicherheitsassistent für Windpark-Teams (HackSTEM 2026, Most Innovative Use of AI), Code Mode, eine Agenten-Sandbox für AnythingMCP (Black Forest Hackathon 2026), und Intent, eine Browser-Erweiterung, die YouTube nach dem eigentlichen Vorhaben ordnet. Früher: ein vernetzter 3D-Drucker mit Raspberry Pi und OctoPi (2021), ein autonomer Lieferroboter mit Arduino, ESP8266 und Firebase (2020) und AR Architect, eine Android-AR-App mit Unity und Vuforia (2019).'
  },
  {
    keys: /\b(award|achievement|win|winner|sih|smart india|auszeichnung\w*|preis\w*|gewonnen|sieg\w*|erfolg\w*)\b/i,
    en: 'Siddharth’s team won Most Innovative Use of AI at HackSTEM 2026 (challenge by Siemens Energy) and placed 3rd in the Robotics Challenge at KA:IGNITE 2026. Earlier, his team won first place for problem statement NH447 (NCR Corporation) at Smart India Hackathon 2020 with a hand-gesture-based ATM PIN entry system.',
    de: 'Siddharths Team hat bei HackSTEM 2026 den Preis „Most Innovative Use of AI“ gewonnen (Aufgabe von Siemens Energy) und bei KA:IGNITE 2026 den 3. Platz in der Robotik-Challenge belegt. Davor hat sein Team beim Smart India Hackathon 2020 den ersten Platz für die Aufgabe NH447 (NCR Corporation) gewonnen, mit einer PIN-Eingabe für Geldautomaten, die per Handgesten gesteuert wird.'
  },
  {
    keys: /\b(experience|work|build|built|career|navarambh|aio|jira|about|who|siddharth|test\w*|sdet|erfahrung\w*|beruf\w*|arbeit\w*|karriere|werdegang)\b/i,
    en: 'Siddharth worked at Navarambh Software as SDE I and then SDE II from July 2021 to October 2025, working on AIO Tests (aiotests.com), a test management app inside Jira where QA teams write test cases, run test cycles and track defects. He led the Vue 3 / TypeScript migration, built 50+ reusable components and Java services, sped up key workflows by up to 40%, and shipped AI and Jira integrations. Before that he was an SDET intern at Frugal Testing (Jan–Jun 2021).',
    de: 'Siddharth war von Juli 2021 bis Oktober 2025 bei Navarambh Software, erst als SDE I, dann als SDE II, und hat an AIO Tests gearbeitet (aiotests.com), einer Testmanagement-App in Jira, in der QA-Teams Testfälle schreiben, Testzyklen durchführen und Fehler verfolgen. Er hat die Migration auf Vue 3 / TypeScript geleitet, über 50 wiederverwendbare Komponenten und Java-Services gebaut, wichtige Abläufe um bis zu 40 % beschleunigt sowie KI- und Jira-Integrationen ausgeliefert. Davor war er SDET-Praktikant bei Frugal Testing (Jan–Jun 2021).'
  }
];

const GREETING = {
  en: 'Hello! I’m a guided résumé assistant. Ask about Siddharth’s experience, AI work, skills, education, projects, or how to reach him.',
  de: 'Hallo! Ich bin ein geführter Lebenslauf-Assistent. Fragen Sie nach Siddharths Erfahrung, KI-Arbeit, Fähigkeiten, Studium, Projekten oder wie Sie ihn erreichen.'
};
const UNKNOWN = {
  en: 'I don’t have a verified answer to that in Siddharth’s résumé. Try experience, AI work, skills, education, projects, or contact. For anything else, please ask him directly.',
  de: 'Dazu habe ich keine verlässliche Antwort aus Siddharths Lebenslauf. Fragen Sie nach Erfahrung, KI-Arbeit, Fähigkeiten, Studium, Projekten oder Kontakt. Alles andere fragen Sie ihn am besten direkt.'
};

export function resumeAnswer(question, lang = 'en') {
  const l = lang === 'de' ? 'de' : 'en';
  if (/^\s*(hello|hi|hey|hallo|moin|servus|guten (tag|morgen|abend))\b/i.test(question)) return GREETING[l];
  return answers.find(a => a.keys.test(question))?.[l] ?? UNKNOWN[l];
}

/* ---------- SafeWindow: GO / DELAY / NO-GO for a wind-farm task ---------- */
// A small copy of the rule check from my HackSTEM project. Plain code decides: every limit is tested at
// every 10-minute step, a missing value never passes, and a window is never split. No AI involved.
export const SW_STEPS = 54; // 08:00–17:00 UTC working hours, 10-minute steps
export const swTime = i => `${String(8 + Math.floor(i / 6)).padStart(2, '0')}:${(i % 6) * 10 || '00'}`;

function swRuleOk([, op, limit], v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return false;
  return op === 'le' ? v <= limit : op === 'lt' ? v < limit : op === 'ge' ? v >= limit : op === 'gt' ? v > limit : false;
}

export function swCheck(day, task, start) {
  const n = Math.ceil(task.duration / 10);
  const ok = Array.from({ length: SW_STEPS }, (_, i) => task.rules.every(r => swRuleOk(r, day[r[0]]?.[i])));
  const fits = s => s + n <= SW_STEPS && ok.slice(s, s + n).every(Boolean);
  const failed = [], seen = new Set();
  for (let i = start; i < start + n; i++) {
    if (i >= SW_STEPS) { if (!seen.has('hours')) { seen.add('hours'); failed.push({ variable: '__outside_hours__', step: i }); } continue; }
    for (const r of task.rules) {
      const key = `${r[0]}:${r[1]}`;
      if (!seen.has(key) && !swRuleOk(r, day[r[0]][i])) { seen.add(key); failed.push({ variable: r[0], op: r[1], limit: r[2], value: day[r[0]][i], step: i }); }
    }
  }
  const window = s => ({ start: s, end: s + n });
  if (fits(start)) return { verdict: 'GO', window: window(start), failed: [], ok, n };
  for (let s = start + 1; s + n <= SW_STEPS; s++) if (fits(s)) return { verdict: 'DELAY', window: window(s), failed, ok, n };
  return { verdict: 'NO-GO', window: null, failed, ok, n };
}
