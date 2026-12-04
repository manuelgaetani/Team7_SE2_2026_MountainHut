import { describe, expect, it } from 'vitest';
import {
  cleanCourses,
  formatPrice,
  MENU_ALLERGENS,
  MENU_DIETS,
  MENU_MARKS,
  menuToText,
  sortMarks,
  textToCourses,
} from './menu-format.js';
import type { MenuCourse, MenuDish } from './menu-format.js';

// MH-11: the API reads the courses and the marks of a menu from its text (R5), to keep only the
// dishes that suit a party (R6-R8), and gives a free text whole (R9). The layout of MH-10 moved
// here from the web app, so the API and the web app read the same text the same way.
// Black box: the layout written by menuToText and read back by textToCourses (equivalence classes
// of the lines, boundary values of prices and marks). White box: each branch of the reader that
// gives null, the escapes, the line endings.

const dish = (patch: Partial<MenuDish> = {}): MenuDish => ({
  name: 'Polenta',
  translation: 'Polenta',
  price: 10,
  description: '',
  marks: [],
  ...patch,
});

// A course and one dish, written by hand as the editor writes them.
const ONE_DISH = '## Primi\n\n### Polenta · € 10\n*Polenta*';

describe('MENU_MARKS', () => {
  it('lists the legend as the five allergens, then the two diets', () => {
    expect(MENU_ALLERGENS).toEqual(['GLUTEN', 'DAIRY', 'EGG', 'NUTS', 'SOY']);
    expect(MENU_DIETS).toEqual(['VEGETARIAN', 'VEGAN']);
    expect(MENU_MARKS.map((m) => m.mark)).toEqual([...MENU_ALLERGENS, ...MENU_DIETS]);
  });

  it('gives each mark the label printed on the menu', () => {
    expect(MENU_MARKS.map((m) => m.label)).toEqual([
      'Gluten',
      'Dairy',
      'Egg',
      'Nuts',
      'Soy',
      'Vegetarian',
      'Vegan',
    ]);
  });
});

describe('formatPrice', () => {
  it.each<[number, string]>([
    [0, '€ 0'],
    [9, '€ 9'],
    [999, '€ 999'],
    [9.5, '€ 9.50'],
    [12.05, '€ 12.05'],
    [0.01, '€ 0.01'],
    [998.99, '€ 998.99'],
  ])('writes %s as "%s": whole euros without decimals, cents with two digits', (price, text) => {
    expect(formatPrice(price)).toBe(text);
  });
});

describe('sortMarks', () => {
  it('puts the marks in the order of the legend: allergens first, then diets', () => {
    expect(sortMarks(['VEGAN', 'SOY', 'GLUTEN', 'VEGETARIAN'])).toEqual([
      'GLUTEN',
      'SOY',
      'VEGETARIAN',
      'VEGAN',
    ]);
  });

  it('gives no mark for no mark', () => {
    expect(sortMarks([])).toEqual([]);
  });

  it('gives all seven marks in the legend order, from the reverse order', () => {
    const all = MENU_MARKS.map((m) => m.mark);
    expect(sortMarks([...all].reverse())).toEqual(all);
  });

  it('counts a mark written twice once', () => {
    expect(sortMarks(['EGG', 'EGG', 'VEGAN'])).toEqual(['EGG', 'VEGAN']);
  });
});

describe('cleanCourses', () => {
  it('trims the texts, rounds the price to cents and sorts the marks', () => {
    const courses: MenuCourse[] = [
      {
        name: '  Primi ',
        dishes: [
          {
            name: ' Polenta ',
            translation: ' Polenta  ',
            price: 9.499,
            description: '\n Hot \n',
            marks: ['VEGAN', 'GLUTEN'],
          },
        ],
      },
    ];
    expect(cleanCourses(courses)).toEqual([
      {
        name: 'Primi',
        dishes: [
          {
            name: 'Polenta',
            translation: 'Polenta',
            price: 9.5,
            description: 'Hot',
            marks: ['GLUTEN', 'VEGAN'],
          },
        ],
      },
    ]);
  });

  it('leaves out the courses without dishes and keeps the order of the others', () => {
    const courses: MenuCourse[] = [
      { name: 'Antipasti', dishes: [] },
      { name: 'Primi', dishes: [dish()] },
      { name: 'Secondi', dishes: [] },
      { name: 'Dolci', dishes: [dish({ name: 'Torta' })] },
    ];
    expect(cleanCourses(courses).map((c) => c.name)).toEqual(['Primi', 'Dolci']);
  });

  it('gives no course for no course', () => {
    expect(cleanCourses([])).toEqual([]);
  });

  it('does not change the courses it is given', () => {
    const courses: MenuCourse[] = [
      { name: ' Primi ', dishes: [dish({ marks: ['VEGAN', 'SOY'] })] },
    ];
    const copy = structuredClone(courses);
    cleanCourses(courses);
    expect(courses).toEqual(copy);
  });
});

describe('menuToText', () => {
  it('writes a course, then each dish after a blank line: name and price, English name', () => {
    expect(
      menuToText([{ name: 'Primi', dishes: [dish(), dish({ name: 'Zuppa', price: 9.5 })] }]),
    ).toBe(`${ONE_DISH}\n\n### Zuppa · € 9.50\n*Polenta*`);
  });

  it('writes the marks with their labels, in the legend order, after the English name', () => {
    const text = menuToText([{ name: 'Primi', dishes: [dish({ marks: ['VEGAN', 'GLUTEN'] })] }]);
    expect(text).toBe(`${ONE_DISH}\nMarks: Gluten, Vegan`);
  });

  it('writes no marks line for a dish without marks', () => {
    expect(menuToText([{ name: 'Primi', dishes: [dish()] }])).not.toContain('Marks:');
  });

  it('writes the description after the marks, one line per line', () => {
    const text = menuToText([
      {
        name: 'Primi',
        dishes: [dish({ marks: ['DAIRY'], description: '**Hot**\n- with cheese\n  - toma' })],
      },
    ]);
    expect(text).toBe(`${ONE_DISH}\nMarks: Dairy\n**Hot**\n- with cheese\n  - toma`);
  });

  it('writes Windows and old Mac line endings of the description as plain new lines', () => {
    const text = menuToText([{ name: 'Primi', dishes: [dish({ description: 'a\r\nb\rc' })] }]);
    expect(text).toBe(`${ONE_DISH}\na\nb\nc`);
  });

  it.each([
    ['a course heading', '## Not a course'],
    ['a dish heading', '### Not a dish · € 5'],
    ['a hash', '#hashtag'],
    ['a marks line', 'Marks: Gluten'],
    ['a marks word without space', 'Marks:Gluten'],
    ['a backslash', '\\ back'],
  ])('puts a backslash before a description line that starts with %s', (_name, line) => {
    const text = menuToText([{ name: 'Primi', dishes: [dish({ description: line })] }]);
    expect(text).toBe(`${ONE_DISH}\n\\${line}`);
  });

  it('separates the courses with a blank line', () => {
    const text = menuToText([
      { name: 'Primi', dishes: [dish()] },
      { name: 'Dolci', dishes: [dish({ name: 'Torta', translation: 'Cake', price: 6 })] },
    ]);
    expect(text).toBe(`${ONE_DISH}\n\n## Dolci\n\n### Torta · € 6\n*Cake*`);
  });

  it('gives an empty text for no course', () => {
    expect(menuToText([])).toBe('');
  });
});

describe('textToCourses', () => {
  const FULL: MenuCourse[] = cleanCourses([
    {
      name: 'Antipasti',
      dishes: [
        dish({
          name: "Tagliere di salumi e formaggi d'alpeggio",
          translation: 'Cured meats and alpine cheeses',
          price: 9.5,
          description: 'Speck, **lardo** and *toma*:\n- bread\n  - rye\n\nServed for two.',
          marks: ['GLUTEN', 'DAIRY'],
        }),
        dish({ name: 'Insalata · € 3', translation: 'Salad', price: 7 }),
      ],
    },
    {
      name: 'Dolci',
      dishes: [
        dish({
          name: 'Strudel di mele',
          translation: 'Apple *strudel*',
          price: 6,
          description: '## not a course\n### not a dish\nMarks: not marks\n\\ a backslash',
          marks: ['VEGAN', 'NUTS', 'VEGETARIAN'],
        }),
      ],
    },
  ]);

  it('reads back the courses written by menuToText (escapes undone, marks in order)', () => {
    expect(textToCourses(menuToText(FULL))).toEqual(FULL);
  });

  it('reads every mark of the legend', () => {
    const marks = MENU_MARKS.map((m) => m.mark);
    expect(textToCourses(menuToText([{ name: 'Primi', dishes: [dish({ marks })] }]))).toEqual([
      { name: 'Primi', dishes: [dish({ marks })] },
    ]);
  });

  it('reads a dish that ends on its English name, without marks or description', () => {
    expect(textToCourses(ONE_DISH)).toEqual([{ name: 'Primi', dishes: [dish()] }]);
  });

  it('reads a dish with a description and no marks', () => {
    expect(textToCourses(`${ONE_DISH}\nHot`)).toEqual([
      { name: 'Primi', dishes: [dish({ description: 'Hot' })] },
    ]);
  });

  it('reads the marks in any order and gives them in the legend order, once each', () => {
    expect(
      textToCourses(`${ONE_DISH}\nMarks: Vegan, Gluten, Gluten`)?.[0]?.dishes[0]?.marks,
    ).toEqual(['GLUTEN', 'VEGAN']);
  });

  it.each<[string, number]>([
    ['€ 0', 0],
    ['€ 9', 9],
    ['€ 9.5', 9.5],
    ['€ 9.50', 9.5],
    ['€ 999.99', 999.99],
  ])('reads the price "%s" as %s', (price, value) => {
    expect(
      textToCourses(`## Primi\n\n### Polenta · ${price}\n*Polenta*`)?.[0]?.dishes[0]?.price,
    ).toBe(value);
  });

  it('accepts Windows and old Mac line endings', () => {
    const text = menuToText(FULL);
    expect(textToCourses(text.replace(/\n/g, '\r\n'))).toEqual(FULL);
    expect(textToCourses(text.replace(/\n/g, '\r'))).toEqual(FULL);
  });

  it('accepts blank lines before the first course and at the end', () => {
    expect(textToCourses(`\n  \n${ONE_DISH}\n\n`)).toEqual([{ name: 'Primi', dishes: [dish()] }]);
  });

  it('trims the blank lines around a description', () => {
    expect(textToCourses(`${ONE_DISH}\n\nHot\n\n`)?.[0]?.dishes[0]?.description).toBe('Hot');
  });

  it('keeps a "## " line as a description line only when escaped', () => {
    expect(textToCourses(`${ONE_DISH}\n\\## Chef's choice`)?.[0]?.dishes[0]?.description).toBe(
      "## Chef's choice",
    );
  });

  it.each([
    ['an empty text', ''],
    ['blank lines only', '\n \n'],
    ['free text', '- Polenta\n- Spezzatino'],
    ['text before the first course', `Today:\n${ONE_DISH}`],
    ['a dish before any course', '### Polenta · € 10\n*Polenta*'],
    ['a course without dishes', '## Primi'],
    ['a course without dishes before another course', `## Antipasti\n\n${ONE_DISH}`],
    ['text between a course and its first dish', `## Primi\nToday\n### Polenta · € 10\n*Polenta*`],
    ['a course heading inside a dish, without dishes after it', `${ONE_DISH}\n## Note`],
    ['a dish heading as the last line', '## Primi\n\n### Polenta · € 10'],
    ['a dish without English name', '## Primi\n\n### Polenta · € 10\nJust polenta'],
    ['an empty English name', '## Primi\n\n### Polenta · € 10\n**'],
    ['a dish without a price', '## Primi\n\n### Polenta\n*Polenta*'],
    ['a price with three decimals', '## Primi\n\n### Polenta · € 9.505\n*Polenta*'],
    ['a price with a comma', '## Primi\n\n### Polenta · € 9,50\n*Polenta*'],
    ['a price without the euro sign', '## Primi\n\n### Polenta · 10\n*Polenta*'],
    ['a negative price', '## Primi\n\n### Polenta · € -1\n*Polenta*'],
    ['an unknown mark', `${ONE_DISH}\nMarks: Gluten, Fish`],
    ['a mark in lower case', `${ONE_DISH}\nMarks: gluten`],
    ['marks without the space after the comma', `${ONE_DISH}\nMarks: Gluten,Dairy`],
  ])('gives null for %s', (_name, text) => {
    expect(textToCourses(text)).toBeNull();
  });
});
