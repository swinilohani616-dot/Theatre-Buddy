/**
 * SQL ORDER BY expression that sorts seat labels the way people read them: by row, then by
 * seat number as a number (A9 before A10), unlike plain text order (A10 before A9).
 */
export const seatLabelOrder = (column: string) =>
  `regexp_replace(${column}, '[0-9]+$', ''), nullif(substring(${column} from '[0-9]+$'), '')::int, ${column}`;
