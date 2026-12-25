-- One row per verse and per 1-, 2- and 3-word sequence within a verse.
DROP TABLE IF EXISTS entries;

CREATE TABLE entries (
  id          integer  PRIMARY KEY,
  value       integer  NOT NULL,  -- standard gematria (finals = regular letters)
  text        text     NOT NULL,  -- consonants only, words separated by spaces
  pointed     text     NOT NULL,  -- same words with vowel points, for display
  word_count  smallint NOT NULL,  -- 1..3 for sequences, the verse length for verses
  is_verse    boolean  NOT NULL,
  book        text     NOT NULL,  -- English name, e.g. "1 Samuel"
  book_he     text     NOT NULL,  -- Hebrew name, e.g. "שמואל א"
  book_order  smallint NOT NULL,  -- 1..39 in the Jewish canonical order
  section     text     NOT NULL,  -- torah | neviim | ketuvim
  chapter     smallint NOT NULL,
  verse       smallint NOT NULL,
  word_start  smallint NOT NULL   -- 1-based position of the first word in the verse
);
