// MH-10: the menu editor writes its courses into the text of a menu and reads them back. Since
// MH-11 the layout lives in `@mountain-hut/shared` (`menu-format.ts`), so the API can filter the
// dishes reading the same text.
export { menuToText, textToCourses } from '@mountain-hut/shared';
