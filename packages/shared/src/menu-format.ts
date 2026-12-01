// MH-10: the menu of a slot is stored as one free text (a small Markdown subset). The menu
// editor of the web app writes its courses into that text, readable as it is, and reads them
// back. MH-11 reads the same courses in the API, to keep only the dishes that suit a party.
//
//   ## Antipasti
//
//   ### Tagliere di salumi · € 9.50
//   *Cured meats and alpine cheeses*
//   Marks: Gluten, Dairy
//   Description, with **bold**, *italic*, "- " items and "  - " sub-items.
//
// A text that does not follow this layout exactly is not a menu of the editor: `textToCourses`
// gives null and the pages show it as formatted free text.

// The five allergens a dish can contain, then what a dish can be.
export const MENU_ALLERGENS = ['GLUTEN', 'DAIRY', 'EGG', 'NUTS', 'SOY'] as const;
export const MENU_DIETS = ['VEGETARIAN', 'VEGAN'] as const;
export type MenuAllergen = (typeof MENU_ALLERGENS)[number];
export type MenuDiet = (typeof MENU_DIETS)[number];
export type MenuMark = MenuAllergen | MenuDiet;

// What a mark says on the menu, in the order of the legend.
export const MENU_MARKS: readonly { mark: MenuMark; label: string }[] = [
  { mark: 'GLUTEN', label: 'Gluten' },
  { mark: 'DAIRY', label: 'Dairy' },
  { mark: 'EGG', label: 'Egg' },
  { mark: 'NUTS', label: 'Nuts' },
  { mark: 'SOY', label: 'Soy' },
  { mark: 'VEGETARIAN', label: 'Vegetarian' },
  { mark: 'VEGAN', label: 'Vegan' },
];

export interface MenuDish {
  // Italian name, as printed on the menu.
  name: string;
  // English name, printed small below.
  translation: string;
  // Euros.
  price: number;
  // Short text with **bold**, *italic*, "- " items and "  - " sub-items.
  description: string;
  marks: MenuMark[];
}

export interface MenuCourse {
  name: string;
  dishes: MenuDish[];
}

// "€ 9" or "€ 9.50".
export const formatPrice = (price: number): string =>
  `€ ${Number.isInteger(price) ? price : price.toFixed(2)}`;

// The marks in the order of the legend.
export const sortMarks = (marks: MenuMark[]): MenuMark[] =>
  MENU_MARKS.map((m) => m.mark).filter((m) => marks.includes(m));

// What is stored: trimmed text, marks in legend order, courses without dishes left out.
export const cleanCourses = (courses: MenuCourse[]): MenuCourse[] =>
  courses
    .filter((c) => c.dishes.length > 0)
    .map((c) => ({
      name: c.name.trim(),
      dishes: c.dishes.map((d) => ({
        name: d.name.trim(),
        translation: d.translation.trim(),
        price: Math.round(d.price * 100) / 100,
        description: d.description.trim(),
        marks: sortMarks(d.marks),
      })),
    }));

const COURSE = /^## (.+)$/;
const DISH = /^### (.+) · € (\d+(?:\.\d{1,2})?)$/;
const TRANSLATION = /^\*(.+)\*$/;
const MARKS = /^Marks: (.+)$/;
const MARKS_PREFIX = 'Marks:';
// A description line that would read as one of the lines above gets a backslash in front.
const needsEscape = (line: string): boolean =>
  line.startsWith('#') || line.startsWith('\\') || line.startsWith(MARKS_PREFIX);

const markOf = (label: string): MenuMark | undefined =>
  MENU_MARKS.find((m) => m.label === label)?.mark;

function dishLines(dish: MenuDish): string[] {
  const lines = [`### ${dish.name} · ${formatPrice(dish.price)}`, `*${dish.translation}*`];
  if (dish.marks.length > 0) {
    const labels = sortMarks(dish.marks).map((m) => MENU_MARKS.find((x) => x.mark === m)?.label);
    lines.push(`Marks: ${labels.join(', ')}`);
  }
  if (dish.description !== '') {
    for (const line of dish.description.replace(/\r\n?/g, '\n').split('\n')) {
      lines.push(needsEscape(line) ? `\\${line}` : line);
    }
  }
  return lines;
}

// The text sent to the API for courses already cleaned (`cleanCourses`).
export function menuToText(courses: MenuCourse[]): string {
  return courses
    .map((course) =>
      [
        `## ${course.name}`,
        ...course.dishes.map((dish) => ['', ...dishLines(dish)].join('\n')),
      ].join('\n'),
    )
    .join('\n\n');
}

// Reads one dish from its lines (heading first); null if they do not follow the layout.
function readDish(lines: string[]): MenuDish | null {
  const head = DISH.exec(lines[0] ?? '');
  const translation = TRANSLATION.exec(lines[1] ?? '');
  if (!head?.[1] || !head[2] || !translation?.[1]) return null;
  let rest = lines.slice(2);
  let marks: MenuMark[] = [];
  const marksLine = MARKS.exec(rest[0] ?? '');
  if (marksLine?.[1]) {
    const found = marksLine[1].split(', ').map(markOf);
    if (found.some((m) => m === undefined)) return null;
    marks = sortMarks(found.filter((m): m is MenuMark => m !== undefined));
    rest = rest.slice(1);
  }
  const description = rest
    .map((line) => (line.startsWith('\\') ? line.slice(1) : line))
    .join('\n')
    .trim();
  return {
    name: head[1],
    translation: translation[1],
    price: Number(head[2]),
    description,
    marks,
  };
}

// The courses written in a text by `menuToText`, or null for any other text.
export function textToCourses(text: string): MenuCourse[] | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const courses: { name: string; dishes: string[][] }[] = [];
  for (const line of lines) {
    const course = DISH.test(line) ? null : COURSE.exec(line);
    const current = courses.at(-1);
    const currentDish = current?.dishes.at(-1);
    if (course?.[1]) courses.push({ name: course[1], dishes: [] });
    else if (DISH.test(line) && current) current.dishes.push([line]);
    else if (currentDish) currentDish.push(line);
    // Only blank lines may come between a course name and its first dish, or before a course.
    else if (line.trim() !== '') return null;
  }
  if (courses.length === 0) return null;

  const result: MenuCourse[] = [];
  for (const course of courses) {
    if (course.dishes.length === 0) return null;
    const dishes: MenuDish[] = [];
    for (const lines of course.dishes) {
      const dish = readDish(lines);
      if (!dish) return null;
      dishes.push(dish);
    }
    result.push({ name: course.name, dishes });
  }
  return result;
}
