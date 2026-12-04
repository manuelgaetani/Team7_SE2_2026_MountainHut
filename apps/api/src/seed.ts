import { menuToText, type DietaryCode, type MenuCourse } from '@mountain-hut/shared';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { PrismaClient } from './generated/prisma/client.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is not defined');

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

// Demo accounts, including the four standard accounts per role plus extra hikers for realistic
// occupancy (MH-12) and active hikes (MH-21). Passwords are public: only for demos and tests.
const SEED_USERS = [
  {
    email: 'employee@mountainhut.com',
    password: 'Password123!',
    role: 'EMPLOYEE',
    fullName: 'Hut Employee',
    phone: '+39 012 3456789',
    emergencyContact: null,
  },
  {
    email: 'employee2@mountainhut.com',
    password: 'Password123!',
    role: 'EMPLOYEE',
    fullName: 'Hut Employee Two',
    phone: '+39 012 3456780',
    emergencyContact: null,
  },
  {
    email: 'warden@mountainhut.com',
    password: 'Password123!',
    role: 'WARDEN',
    fullName: 'Hut Warden',
    phone: '+39 012 3456781',
    emergencyContact: null,
  },
  {
    email: 'hiker@mountainhut.com',
    password: 'Password123!',
    role: 'HIKER',
    fullName: 'Demo Hiker',
    phone: '+39 333 1234567',
    emergencyContact: 'Maria Rossi (+39 333 9876543)',
  },
  {
    email: 'marco.rossi@mountainhut.com',
    password: 'Password123!',
    role: 'HIKER',
    fullName: 'Marco Rossi',
    phone: '+39 347 2109845',
    emergencyContact: 'Anna Rossi (+39 347 1122334)',
  },
  {
    email: 'elena.bianchi@mountainhut.com',
    password: 'Password123!',
    role: 'HIKER',
    fullName: 'Elena Bianchi',
    phone: '+39 348 5541290',
    emergencyContact: 'Paolo Bianchi (+39 348 9988776)',
  },
  {
    email: 'luca.ferrari@mountainhut.com',
    password: 'Password123!',
    role: 'HIKER',
    fullName: 'Luca Ferrari',
    phone: '+39 339 7782314',
    emergencyContact: 'Giulia Ferrari (+39 339 4455667)',
  },
  {
    email: 'sara.conti@mountainhut.com',
    password: 'Password123!',
    role: 'HIKER',
    fullName: 'Sara Conti',
    phone: '+39 320 6618902',
    emergencyContact: 'Davide Conti (+39 320 1239876)',
  },
  {
    email: 'chiara.moretti@mountainhut.com',
    password: 'Password123!',
    role: 'HIKER',
    fullName: 'Chiara Moretti',
    phone: '+39 340 8821304',
    emergencyContact: 'Matteo Moretti (+39 340 5512098)',
  },
] as const;

type SeedEmail = (typeof SEED_USERS)[number]['email'];

const DAYS = 14;
// Three contiguous lunch services and three contiguous dinner services: slots of a day never
// overlap (MH-02, issue #31), they only touch.
const TIMES = [
  ['12:00', '13:00'],
  ['13:00', '14:00'],
  ['14:00', '15:00'],
  ['18:00', '19:00'],
  ['19:00', '20:00'],
  ['20:00', '21:00'],
] as const;

// Tables of every slot: number and seats (24 seats in all).
const TABLES = [
  { tableNumber: 1, seats: 2 },
  { tableNumber: 2, seats: 2 },
  { tableNumber: 3, seats: 4 },
  { tableNumber: 4, seats: 4 },
  { tableNumber: 5, seats: 6 },
  { tableNumber: 6, seats: 6 },
];

// MH-10 & MH-11: structured menus formatted with `menuToText` so they open in the menu editor
// and support full diet/allergen filtering on the Meals page. Dish descriptions showcase bold,
// italic, item lists and sub-items.
const LUNCH_COURSES: MenuCourse[] = [
  {
    name: 'Antipasti',
    dishes: [
      {
        name: 'Tagliere dei Sibillini',
        translation: 'Local cured meats and alpine cheeses',
        price: 11,
        marks: ['GLUTEN', 'DAIRY'],
        description: [
          'Served with **warm sourdough bread** and *mountain wildflower honey*:',
          '- Aged pecorino and fresh caciotta',
          '  - Produced in Castelluccio',
          '  - Paired with organic chestnut honey',
          '- Prosciutto di Norcia and lonza',
        ].join('\n'),
      },
      {
        name: 'Bruschette ai funghi porcini',
        translation: 'Toasted rustic bread with sautéed wild porcini',
        price: 8.5,
        marks: ['GLUTEN', 'VEGETARIAN', 'VEGAN'],
        description: 'Drizzled with **extra-virgin olive oil** and *wild mountain thyme*.',
      },
    ],
  },
  {
    name: 'Primi',
    dishes: [
      {
        name: 'Zuppa di lenticchie di Castelluccio',
        translation: 'Traditional Castelluccio lentil soup',
        price: 10,
        marks: ['VEGETARIAN', 'VEGAN'],
        description: [
          'Slow-simmered **PGI Castelluccio lentils** with *aromatic herbs*:',
          '- Naturally gluten-free and dairy-free',
          '- Served steaming hot for hikers',
        ].join('\n'),
      },
      {
        name: 'Tagliatelle al ragù di cinghiale',
        translation: 'Fresh egg pasta with slow-braised wild boar ragù',
        price: 13,
        marks: ['GLUTEN', 'EGG'],
        description: 'Handmade pasta tossed with *juniper-scented wild boar sauce*.',
      },
      {
        name: 'Polenta ai funghi porcini',
        translation: 'Creamy alpine cornmeal polenta with porcini mushrooms',
        price: 12,
        marks: ['DAIRY', 'VEGETARIAN'],
        description:
          'Stone-ground cornmeal topped with **local porcini** and *melted mountain butter*.',
      },
    ],
  },
  {
    name: 'Secondi',
    dishes: [
      {
        name: "Grigliata mista d'alta quota",
        translation: 'Alpine mixed grill with rosemary roasted potatoes',
        price: 16,
        marks: [],
        description: [
          'Chargrilled over beechwood embers:',
          '- Local pork sausage and lamb chops',
          '- Oven-roasted **mountain potatoes**',
          '  - Seasoned with rosemary and sea salt',
        ].join('\n'),
      },
      {
        name: 'Tofu alle erbe di montagna',
        translation: 'Herb-marinated grilled tofu with seasonal vegetables',
        price: 13.5,
        marks: ['SOY', 'VEGETARIAN', 'VEGAN'],
        description: 'Pan-seared tofu with *alpine oregano*, zucchini and bell peppers.',
      },
    ],
  },
  {
    name: 'Dolci',
    dishes: [
      {
        name: 'Torta di mele e noci',
        translation: 'Homemade apple and walnut cake',
        price: 6,
        marks: ['GLUTEN', 'DAIRY', 'EGG', 'NUTS', 'VEGETARIAN'],
        description: 'Baked fresh every morning with **Sibillini apples** and *toasted walnuts*.',
      },
      {
        name: 'Macedonia ai frutti di bosco',
        translation: 'Fresh mountain berries salad',
        price: 5.5,
        marks: ['VEGETARIAN', 'VEGAN'],
        description: 'Blueberries, raspberries and blackberries with a hint of *lemon zest*.',
      },
    ],
  },
];

const DINNER_COURSES: MenuCourse[] = [
  {
    name: 'Antipasti',
    dishes: [
      {
        name: 'Crema di zucca e castagne',
        translation: 'Velvety pumpkin and roasted chestnut soup',
        price: 9,
        marks: ['VEGETARIAN', 'VEGAN'],
        description: 'Warm autumn cream finished with **roasted chestnuts** and *sage oil*.',
      },
      {
        name: 'Formaggio fuso con polenta',
        translation: 'Melted alpine cheese over grilled polenta',
        price: 10,
        marks: ['DAIRY', 'VEGETARIAN'],
        description: 'Crisp cornmeal slices under **rich melted pasture cheese**.',
      },
    ],
  },
  {
    name: 'Primi',
    dishes: [
      {
        name: 'Polenta taragna',
        translation: 'Buckwheat polenta folded with mountain cheeses',
        price: 13,
        marks: ['DAIRY', 'VEGETARIAN'],
        description: [
          'Our signature **high-altitude dinner dish**:',
          '- Stone-ground buckwheat and yellow cornmeal',
          '- Folded with *aged alpine cheeses*',
          '  - Rich, hearty and naturally gluten-free',
        ].join('\n'),
      },
      {
        name: 'Pappardelle ai porcini',
        translation: 'Wide egg ribbons with wild porcini mushrooms',
        price: 14,
        marks: ['GLUTEN', 'EGG', 'VEGETARIAN'],
        description: 'Fresh egg pappardelle with *garlic, parsley and white wine*.',
      },
    ],
  },
  {
    name: 'Secondi',
    dishes: [
      {
        name: 'Spezzatino di manzo alla birra',
        translation: 'Slow-braised alpine beef stew',
        price: 16.5,
        marks: ['GLUTEN'],
        description: 'Tender beef simmered in *craft amber ale* with carrots and mountain herbs.',
      },
      {
        name: 'Verdure grigliate e ceci speziati',
        translation: 'Chargrilled vegetables with spiced chickpeas',
        price: 13,
        marks: ['VEGETARIAN', 'VEGAN'],
        description:
          'Warm roasted chickpeas with **seasonal grilled vegetables** and *smoked paprika*.',
      },
    ],
  },
  {
    name: 'Dolci',
    dishes: [
      {
        name: 'Strudel di mele della casa',
        translation: 'House apple strudel with cinnamon and pine nuts',
        price: 6.5,
        marks: ['GLUTEN', 'NUTS', 'VEGETARIAN'],
        description: 'Served warm with *cinnamon sugar* and toasted pine nuts.',
      },
    ],
  },
];

const LUNCH_MENU_TEXT = menuToText(LUNCH_COURSES);
const DINNER_MENU_TEXT = menuToText(DINNER_COURSES);

// MH-10 & MH-11: structured menus formatted with `menuToText` so they open in the menu editor
// and support full diet/allergen filtering on the Meals page. Dish descriptions showcase bold,
// italic, item lists and sub-items.
const LUNCH_COURSES: MenuCourse[] = [
  {
    name: 'Antipasti',
    dishes: [
      {
        name: 'Tagliere dei Sibillini',
        translation: 'Local cured meats and alpine cheeses',
        price: 11,
        marks: ['GLUTEN', 'DAIRY'],
        description: [
          'Served with **warm sourdough bread** and *mountain wildflower honey*:',
          '- Aged pecorino and fresh caciotta',
          '  - Produced in Castelluccio',
          '  - Paired with organic chestnut honey',
          '- Prosciutto di Norcia and lonza',
        ].join('\n'),
      },
      {
        name: 'Bruschette ai funghi porcini',
        translation: 'Toasted rustic bread with sautéed wild porcini',
        price: 8.5,
        marks: ['GLUTEN', 'VEGETARIAN', 'VEGAN'],
        description: 'Drizzled with **extra-virgin olive oil** and *wild mountain thyme*.',
      },
    ],
  },
  {
    name: 'Primi',
    dishes: [
      {
        name: 'Zuppa di lenticchie di Castelluccio',
        translation: 'Traditional Castelluccio lentil soup',
        price: 10,
        marks: ['VEGETARIAN', 'VEGAN'],
        description: [
          'Slow-simmered **PGI Castelluccio lentils** with *aromatic herbs*:',
          '- Naturally gluten-free and dairy-free',
          '- Served steaming hot for hikers',
        ].join('\n'),
      },
      {
        name: 'Tagliatelle al ragù di cinghiale',
        translation: 'Fresh egg pasta with slow-braised wild boar ragù',
        price: 13,
        marks: ['GLUTEN', 'EGG'],
        description: 'Handmade pasta tossed with *juniper-scented wild boar sauce*.',
      },
      {
        name: 'Polenta ai funghi porcini',
        translation: 'Creamy alpine cornmeal polenta with porcini mushrooms',
        price: 12,
        marks: ['DAIRY', 'VEGETARIAN'],
        description:
          'Stone-ground cornmeal topped with **local porcini** and *melted mountain butter*.',
      },
    ],
  },
  {
    name: 'Secondi',
    dishes: [
      {
        name: "Grigliata mista d'alta quota",
        translation: 'Alpine mixed grill with rosemary roasted potatoes',
        price: 16,
        marks: [],
        description: [
          'Chargrilled over beechwood embers:',
          '- Local pork sausage and lamb chops',
          '- Oven-roasted **mountain potatoes**',
          '  - Seasoned with rosemary and sea salt',
        ].join('\n'),
      },
      {
        name: 'Tofu alle erbe di montagna',
        translation: 'Herb-marinated grilled tofu with seasonal vegetables',
        price: 13.5,
        marks: ['SOY', 'VEGETARIAN', 'VEGAN'],
        description: 'Pan-seared tofu with *alpine oregano*, zucchini and bell peppers.',
      },
    ],
  },
  {
    name: 'Dolci',
    dishes: [
      {
        name: 'Torta di mele e noci',
        translation: 'Homemade apple and walnut cake',
        price: 6,
        marks: ['GLUTEN', 'DAIRY', 'EGG', 'NUTS', 'VEGETARIAN'],
        description: 'Baked fresh every morning with **Sibillini apples** and *toasted walnuts*.',
      },
      {
        name: 'Macedonia ai frutti di bosco',
        translation: 'Fresh mountain berries salad',
        price: 5.5,
        marks: ['VEGETARIAN', 'VEGAN'],
        description: 'Blueberries, raspberries and blackberries with a hint of *lemon zest*.',
      },
    ],
  },
];

const DINNER_COURSES: MenuCourse[] = [
  {
    name: 'Antipasti',
    dishes: [
      {
        name: 'Crema di zucca e castagne',
        translation: 'Velvety pumpkin and roasted chestnut soup',
        price: 9,
        marks: ['VEGETARIAN', 'VEGAN'],
        description: 'Warm autumn cream finished with **roasted chestnuts** and *sage oil*.',
      },
      {
        name: 'Formaggio fuso con polenta',
        translation: 'Melted alpine cheese over grilled polenta',
        price: 10,
        marks: ['DAIRY', 'VEGETARIAN'],
        description: 'Crisp cornmeal slices under **rich melted pasture cheese**.',
      },
    ],
  },
  {
    name: 'Primi',
    dishes: [
      {
        name: 'Polenta taragna',
        translation: 'Buckwheat polenta folded with mountain cheeses',
        price: 13,
        marks: ['DAIRY', 'VEGETARIAN'],
        description: [
          'Our signature **high-altitude dinner dish**:',
          '- Stone-ground buckwheat and yellow cornmeal',
          '- Folded with *aged alpine cheeses*',
          '  - Rich, hearty and naturally gluten-free',
        ].join('\n'),
      },
      {
        name: 'Pappardelle ai porcini',
        translation: 'Wide egg ribbons with wild porcini mushrooms',
        price: 14,
        marks: ['GLUTEN', 'EGG', 'VEGETARIAN'],
        description: 'Fresh egg pappardelle with *garlic, parsley and white wine*.',
      },
    ],
  },
  {
    name: 'Secondi',
    dishes: [
      {
        name: 'Spezzatino di manzo alla birra',
        translation: 'Slow-braised alpine beef stew',
        price: 16.5,
        marks: ['GLUTEN'],
        description: 'Tender beef simmered in *craft amber ale* with carrots and mountain herbs.',
      },
      {
        name: 'Verdure grigliate e ceci speziati',
        translation: 'Chargrilled vegetables with spiced chickpeas',
        price: 13,
        marks: ['VEGETARIAN', 'VEGAN'],
        description:
          'Warm roasted chickpeas with **seasonal grilled vegetables** and *smoked paprika*.',
      },
    ],
  },
  {
    name: 'Dolci',
    dishes: [
      {
        name: 'Strudel di mele della casa',
        translation: 'House apple strudel with cinnamon and pine nuts',
        price: 6.5,
        marks: ['GLUTEN', 'NUTS', 'VEGETARIAN'],
        description: 'Served warm with *cinnamon sugar* and toasted pine nuts.',
      },
    ],
  },
];

const LUNCH_MENU_TEXT = menuToText(LUNCH_COURSES);
const DINNER_MENU_TEXT = menuToText(DINNER_COURSES);

// MH-20: the hut's list of hikes the hikers can start from (issue #49). Upserted by destination
// and route, so running the seed again adds nothing twice.
const PREDEFINED_HIKES = [
  {
    destination: 'Monte Vettore',
    route: 'From Forca di Presta via Rifugio Zilioli',
    passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
  },
  {
    destination: 'Lago di Pilato',
    route: 'From Foce along the Valle del Lago',
    passagePoints: ['Foce', 'Le Svolte'],
  },
  {
    destination: 'Cima del Redentore',
    route: 'From Forca di Presta along the ridge past Pizzo del Diavolo',
    passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli', 'Pizzo del Diavolo'],
  },
  {
    destination: 'Monte Vettoretto',
    route: 'From Forca di Presta along the grassy south ridge',
    passagePoints: ['Forca di Presta'],
  },
];

// Demo anchor date: Monday 7 December 2026. All demo slots, menus, bookings and hikes are
// positioned relative to this date (7 December onwards for active/upcoming demo scenarios).
const DEMO_YEAR = 2026;
const DEMO_MONTH_INDEX = 11; // December (0-based)
const DEMO_DAY = 7;

// Prisma reads the @db.Date and @db.Time columns as Dates in UTC.
const dayAt = (offset: number): Date =>
  new Date(Date.UTC(DEMO_YEAR, DEMO_MONTH_INDEX, DEMO_DAY + offset));
const timeOf = (hhmm: string): Date => new Date(`1970-01-01T${hhmm}:00Z`);

// Hike departure/return are stored as TIMESTAMP without time zone holding the hut's local wall
// clock, represented in UTC (same convention as prisma-hikes.repository.ts).
const momentAt = (dayOffset: number, hhmm: string): Date => {
  const d = dayAt(dayOffset);
  const [hours, minutes] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hours, minutes, 0));
};

// Timestamptz helper for check-in timestamps (real instant in local time).
const localInstantAt = (dayOffset: number, hhmm: string): Date => {
  const [hours, minutes] = hhmm.split(':').map(Number);
  return new Date(DEMO_YEAR, DEMO_MONTH_INDEX, DEMO_DAY + dayOffset, hours, minutes, 0);
};

interface SeedRequirement {
  restrictions: DietaryCode[];
  allergies: boolean;
  description: string;
}

interface SeedBooking {
  dayOffset: number;
  startTime: (typeof TIMES)[number][0];
  email: SeedEmail;
  partySize: number;
  tables: { tableNumber: number; assignedSeats: number }[];
  requirements?: SeedRequirement[];
}

// Bookings across today, tomorrow and day + 2:
// - Day 0 spans Full (24/24), High (18/24 & 16/24), Medium (12/24), Low (4/24) and Empty (0/24)
//   for MH-12 occupancy monitoring and Floor Plan inspection.
// - Day + 2 gives Demo Hiker a confirmed booking well outside the 2h cutoff with predefined
//   allergies + "Other" free text, ready to demonstrate Modify Booking (calendar + allergies).
const DEMO_BOOKINGS: SeedBooking[] = [
  // Today 12:00-13:00 — FULL (24 / 24 seats, 0 remaining)
  {
    dayOffset: 0,
    startTime: '12:00',
    email: 'hiker@mountainhut.com',
    partySize: 2,
    tables: [{ tableNumber: 1, assignedSeats: 2 }],
    requirements: [{ restrictions: ['GLUTEN_FREE'], allergies: false, description: '' }],
  },
  {
    dayOffset: 0,
    startTime: '12:00',
    email: 'marco.rossi@mountainhut.com',
    partySize: 2,
    tables: [{ tableNumber: 2, assignedSeats: 2 }],
  },
  {
    dayOffset: 0,
    startTime: '12:00',
    email: 'elena.bianchi@mountainhut.com',
    partySize: 4,
    tables: [{ tableNumber: 3, assignedSeats: 4 }],
    requirements: [{ restrictions: ['VEGAN'], allergies: false, description: '' }],
  },
  {
    dayOffset: 0,
    startTime: '12:00',
    email: 'luca.ferrari@mountainhut.com',
    partySize: 4,
    tables: [{ tableNumber: 4, assignedSeats: 4 }],
    requirements: [
      { restrictions: ['LACTOSE_FREE', 'NUT_FREE'], allergies: false, description: '' },
    ],
  },
  {
    dayOffset: 0,
    startTime: '12:00',
    email: 'sara.conti@mountainhut.com',
    partySize: 6,
    tables: [{ tableNumber: 5, assignedSeats: 6 }],
    requirements: [
      { restrictions: ['GLUTEN_FREE'], allergies: true, description: 'Severe sesame allergy' },
    ],
  },
  {
    dayOffset: 0,
    startTime: '12:00',
    email: 'chiara.moretti@mountainhut.com',
    partySize: 6,
    tables: [{ tableNumber: 6, assignedSeats: 6 }],
  },

  // Today 13:00-14:00 — High occupancy (16 / 24 seats, 8 remaining)
  {
    dayOffset: 0,
    startTime: '13:00',
    email: 'marco.rossi@mountainhut.com',
    partySize: 4,
    tables: [{ tableNumber: 3, assignedSeats: 4 }],
    requirements: [{ restrictions: ['VEGETARIAN'], allergies: false, description: '' }],
  },
  {
    dayOffset: 0,
    startTime: '13:00',
    email: 'elena.bianchi@mountainhut.com',
    partySize: 6,
    tables: [{ tableNumber: 5, assignedSeats: 6 }],
    requirements: [{ restrictions: ['EGG_FREE', 'NUT_FREE'], allergies: false, description: '' }],
  },
  {
    dayOffset: 0,
    startTime: '13:00',
    email: 'luca.ferrari@mountainhut.com',
    partySize: 6,
    tables: [{ tableNumber: 6, assignedSeats: 6 }],
    requirements: [{ restrictions: [], allergies: true, description: 'Shellfish allergy' }],
  },

  // Today 14:00-15:00 — Low occupancy (4 / 24 seats, 20 remaining)
  {
    dayOffset: 0,
    startTime: '14:00',
    email: 'sara.conti@mountainhut.com',
    partySize: 4,
    tables: [{ tableNumber: 3, assignedSeats: 4 }],
  },

  // Today 18:00-19:00 — Half full (12 / 24 seats, 12 remaining)
  {
    dayOffset: 0,
    startTime: '18:00',
    email: 'hiker@mountainhut.com',
    partySize: 4,
    tables: [{ tableNumber: 3, assignedSeats: 4 }],
    requirements: [
      {
        restrictions: ['GLUTEN_FREE', 'LACTOSE_FREE'],
        allergies: true,
        description: 'Peanut and sesame allergy',
      },
    ],
  },
  {
    dayOffset: 0,
    startTime: '18:00',
    email: 'chiara.moretti@mountainhut.com',
    partySize: 2,
    tables: [{ tableNumber: 1, assignedSeats: 2 }],
  },
  {
    dayOffset: 0,
    startTime: '18:00',
    email: 'marco.rossi@mountainhut.com',
    partySize: 6,
    tables: [{ tableNumber: 5, assignedSeats: 6 }],
  },

  // Today 19:00-20:00 — High occupancy (18 / 24 seats, 6 remaining)
  {
    dayOffset: 0,
    startTime: '19:00',
    email: 'elena.bianchi@mountainhut.com',
    partySize: 6,
    tables: [{ tableNumber: 5, assignedSeats: 6 }],
  },
  {
    dayOffset: 0,
    startTime: '19:00',
    email: 'luca.ferrari@mountainhut.com',
    partySize: 6,
    tables: [{ tableNumber: 6, assignedSeats: 6 }],
  },
  {
    dayOffset: 0,
    startTime: '19:00',
    email: 'sara.conti@mountainhut.com',
    partySize: 4,
    tables: [{ tableNumber: 3, assignedSeats: 4 }],
  },
  {
    dayOffset: 0,
    startTime: '19:00',
    email: 'chiara.moretti@mountainhut.com',
    partySize: 2,
    tables: [{ tableNumber: 1, assignedSeats: 2 }],
  },

  // Today 20:00-21:00 — Empty (0 / 24 seats, 24 remaining) and no menu yet (for MH-10 demo).

  // Tomorrow (day + 1) — moderate occupancy
  {
    dayOffset: 1,
    startTime: '12:00',
    email: 'marco.rossi@mountainhut.com',
    partySize: 4,
    tables: [{ tableNumber: 3, assignedSeats: 4 }],
  },
  {
    dayOffset: 1,
    startTime: '12:00',
    email: 'elena.bianchi@mountainhut.com',
    partySize: 6,
    tables: [{ tableNumber: 5, assignedSeats: 6 }],
  },
  {
    dayOffset: 1,
    startTime: '19:00',
    email: 'luca.ferrari@mountainhut.com',
    partySize: 6,
    tables: [{ tableNumber: 5, assignedSeats: 6 }],
  },

  // Day + 2 — Demo Hiker's modifiable booking (for Modify Booking calendar & allergies demo)
  {
    dayOffset: 2,
    startTime: '12:00',
    email: 'hiker@mountainhut.com',
    partySize: 3,
    tables: [{ tableNumber: 3, assignedSeats: 3 }],
    requirements: [
      {
        restrictions: ['GLUTEN_FREE', 'VEGETARIAN'],
        allergies: true,
        description: 'Sesame seeds',
      },
    ],
  },
];

async function seedPredefinedHikes(): Promise<Map<string, number>> {
  const ids = new Map<string, number>();
  for (const hike of PREDEFINED_HIKES) {
    const row = await prisma.predefinedHike.upsert({
      where: { destination_route: { destination: hike.destination, route: hike.route } },
      update: { passagePoints: hike.passagePoints },
      create: hike,
    });
    ids.set(hike.destination, row.id);
  }
  console.log(`Seeded ${PREDEFINED_HIKES.length} predefined hikes`);
  return ids;
}

// Completely wipes every table in the database in FK-safe order so no stale test data
// (such as old users, tokens, notifications, or far-future 2070 slots/bookings/hikes) remains.
async function resetDatabase() {
  await prisma.$transaction([
    prisma.notification.deleteMany(),
    prisma.passwordResetToken.deleteMany(),
    prisma.refreshToken.deleteMany(),
    prisma.hike.deleteMany(),
    prisma.predefinedHike.deleteMany(),
    prisma.partyRequirement.deleteMany(),
    prisma.bookingTable.deleteMany(),
    prisma.booking.deleteMany(),
    prisma.menu.deleteMany(),
    prisma.slotTable.deleteMany(),
    prisma.slot.deleteMany(),
    prisma.hiker.deleteMany(),
    prisma.user.deleteMany(),
  ]);
  console.log('Reset database: cleared all tables');
}

// Creates the account, or resets its password and role if it exists, with its profile.
async function seedUser(seed: (typeof SEED_USERS)[number]): Promise<number> {
  const passwordHash = await bcrypt.hash(seed.password, 10);
  const user = await prisma.user.upsert({
    where: { email: seed.email },
    update: { password: passwordHash, role: seed.role },
    create: { email: seed.email, password: passwordHash, role: seed.role },
  });

  const hiker = await prisma.hiker.upsert({
    where: { userId: user.id },
    update: {
      fullName: seed.fullName,
      phone: seed.phone,
      emergencyContact: seed.emergencyContact,
    },
    create: {
      userId: user.id,
      fullName: seed.fullName,
      phone: seed.phone,
      emergencyContact: seed.emergencyContact,
    },
  });

  console.log(`Seeded ${seed.role.toLowerCase()} user: ${seed.email} (password: ${seed.password})`);
  return hiker.id;
}

async function seedSlotsAndMenus(): Promise<Map<string, number>> {
  const slotIds = new Map<string, number>();
  let menuCount = 0;

  for (let day = 0; day < DAYS; day++) {
    const date = dayAt(day);
    for (const [start, end] of TIMES) {
      // Seed lunch menus on 12:00/13:00/14:00 and dinner menus on 18:00/19:00 for the first 7
      // days; leave 20:00-21:00 without a menu so staff can demonstrate MH-10 (create / reuse).
      let menuText: string | null = null;
      if (day < 7) {
        if (start === '12:00' || start === '13:00' || start === '14:00') {
          menuText = LUNCH_MENU_TEXT;
        } else if (start === '18:00' || start === '19:00') {
          menuText = DINNER_MENU_TEXT;
        }
      }

      const slot = await prisma.slot.create({
        data: {
          date,
          startTime: timeOf(start),
          endTime: timeOf(end),
          tables: { create: TABLES },
          ...(menuText ? { menu: { create: { text: menuText } } } : {}),
        },
      });

      slotIds.set(`${day}:${start}`, slot.id);
      if (menuText) menuCount++;
    }
  }

  console.log(
    `Seeded ${DAYS * TIMES.length} slots with ${TABLES.length} tables each and ${menuCount} menus`,
  );
  return slotIds;
}

async function seedBookings(
  hikerIds: Map<SeedEmail, number>,
  slotIds: Map<string, number>,
): Promise<void> {
  for (const booking of DEMO_BOOKINGS) {
    const hikerId = hikerIds.get(booking.email);
    const slotId = slotIds.get(`${booking.dayOffset}:${booking.startTime}`);
    if (!hikerId || !slotId) {
      throw new Error(`Missing hiker or slot for booking ${booking.email} ${booking.startTime}`);
    }

    await prisma.booking.create({
      data: {
        hikerId,
        slotId,
        partySize: booking.partySize,
        status: 'CONFIRMED',
        tables: {
          create: booking.tables.map((t) => ({
            tableNumber: t.tableNumber,
            assignedSeats: t.assignedSeats,
          })),
        },
        ...(booking.requirements?.length
          ? {
              requirements: {
                create: booking.requirements.map((r) => ({
                  restrictions: r.restrictions,
                  allergies: r.allergies,
                  description: r.description,
                })),
              },
            }
          : {}),
      },
    });
  }

  console.log(`Seeded ${DEMO_BOOKINGS.length} confirmed bookings with dietary requirements`);
}

async function seedHikes(
  hikerIds: Map<SeedEmail, number>,
  predefinedIds: Map<string, number>,
): Promise<void> {
  const hikerIdOf = (email: SeedEmail): number => {
    const id = hikerIds.get(email);
    if (!id) throw new Error(`Missing hiker id for ${email}`);
    return id;
  };

  // Wide daytime windows (07:00 - 19:30) ensure active hikes stay in progress throughout the whole
  // demo day regardless of the presentation hour.
  const demoHikes = [
    // Active (Under way) — Demo Hiker: visible in MH-21 and ready to confirm safe arrival in MH-22.
    {
      hikerId: hikerIdOf('hiker@mountainhut.com'),
      predefinedHikeId: predefinedIds.get('Monte Vettore') ?? null,
      destination: 'Monte Vettore',
      route: 'From Forca di Presta via Rifugio Zilioli',
      passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
      departureAt: momentAt(0, '07:00'),
      returnAt: momentAt(0, '19:00'),
      checkedInAt: localInstantAt(0, '07:05'),
    },
    // Active (No check-in) — Marco Rossi: surfaces first in Staff Hikes (MH-21) with warning badge.
    {
      hikerId: hikerIdOf('marco.rossi@mountainhut.com'),
      predefinedHikeId: predefinedIds.get('Lago di Pilato') ?? null,
      destination: 'Lago di Pilato',
      route: 'From Foce along the Valle del Lago',
      passagePoints: ['Foce', 'Le Svolte'],
      departureAt: momentAt(0, '07:30'),
      returnAt: momentAt(0, '18:00'),
      checkedInAt: null,
    },
    // Active (Under way) — Elena Bianchi
    {
      hikerId: hikerIdOf('elena.bianchi@mountainhut.com'),
      predefinedHikeId: predefinedIds.get('Cima del Redentore') ?? null,
      destination: 'Cima del Redentore',
      route: 'From Forca di Presta along the ridge past Pizzo del Diavolo',
      passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli', 'Pizzo del Diavolo'],
      departureAt: momentAt(0, '07:15'),
      returnAt: momentAt(0, '18:30'),
      checkedInAt: localInstantAt(0, '07:20'),
    },
    // Active (Under way) — Luca Ferrari (custom route, not predefined)
    {
      hikerId: hikerIdOf('luca.ferrari@mountainhut.com'),
      predefinedHikeId: null,
      destination: 'Pizzo della Regina',
      route: 'Via the Chiaretto lake and eastern ridge',
      passagePoints: ['Viso Mozzo', 'Colle della Croce'],
      departureAt: momentAt(0, '08:00'),
      returnAt: momentAt(0, '19:30'),
      checkedInAt: localInstantAt(0, '08:05'),
    },
    // Planned (tomorrow) — Demo Hiker: enables demonstrating overlap rejection in MH-20.
    {
      hikerId: hikerIdOf('hiker@mountainhut.com'),
      predefinedHikeId: predefinedIds.get('Monte Vettoretto') ?? null,
      destination: 'Monte Vettoretto',
      route: 'From Forca di Presta along the grassy south ridge',
      passagePoints: ['Forca di Presta'],
      departureAt: momentAt(1, '08:00'),
      returnAt: momentAt(1, '14:00'),
      checkedInAt: null,
    },
    // Planned (tomorrow) — Sara Conti
    {
      hikerId: hikerIdOf('sara.conti@mountainhut.com'),
      predefinedHikeId: predefinedIds.get('Lago di Pilato') ?? null,
      destination: 'Lago di Pilato',
      route: 'From Foce along the Valle del Lago',
      passagePoints: ['Foce', 'Le Svolte'],
      departureAt: momentAt(1, '07:30'),
      returnAt: momentAt(1, '15:30'),
      checkedInAt: null,
    },
    // Past — Demo Hiker
    {
      hikerId: hikerIdOf('hiker@mountainhut.com'),
      predefinedHikeId: predefinedIds.get('Monte Vettoretto') ?? null,
      destination: 'Monte Vettoretto',
      route: 'From Forca di Presta along the grassy south ridge',
      passagePoints: ['Forca di Presta'],
      departureAt: momentAt(-2, '08:00'),
      returnAt: momentAt(-2, '13:30'),
      checkedInAt: localInstantAt(-2, '08:05'),
    },
    // Past — Chiara Moretti
    {
      hikerId: hikerIdOf('chiara.moretti@mountainhut.com'),
      predefinedHikeId: predefinedIds.get('Monte Vettore') ?? null,
      destination: 'Monte Vettore',
      route: 'From Forca di Presta via Rifugio Zilioli',
      passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
      departureAt: momentAt(-1, '07:00'),
      returnAt: momentAt(-1, '15:00'),
      checkedInAt: localInstantAt(-1, '07:10'),
    },
  ];

  for (const hike of demoHikes) {
    await prisma.hike.create({ data: hike });
  }

  console.log(`Seeded ${demoHikes.length} hikes (4 active today, 2 planned, 2 past)`);
}

// With --on-start (how the Docker image runs it at every start) the seed runs only when
// SEED_DEMO_DATA is "true" and the database has no users: a new installation of a release gets
// the demo data, an existing one keeps its own, and the development and CI stacks stay empty.
async function isEmpty(): Promise<boolean> {
  return (await prisma.user.count()) === 0;
}

async function main() {
  if (process.argv.includes('--on-start')) {
    if (process.env.SEED_DEMO_DATA !== 'true') return;
    if (!(await isEmpty())) {
      console.log('The database already has users: demo data not seeded');
      return;
    }
  }

  await resetDatabase();

  const hikerIds = new Map<SeedEmail, number>();
  for (const user of SEED_USERS) {
    const hikerId = await seedUser(user);
    hikerIds.set(user.email, hikerId);
  }

  const predefinedIds = await seedPredefinedHikes();
  const slotIds = await seedSlotsAndMenus();
  await seedBookings(hikerIds, slotIds);
  await seedHikes(hikerIds, predefinedIds);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
