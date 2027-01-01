-- The lemma and shoresh (root) of every word, from the Open Scriptures Hebrew Bible and Hebrew Lexicon.
DROP TABLE IF EXISTS word_roots;
CREATE TABLE word_roots (
  book_order  smallint NOT NULL,
  chapter     smallint NOT NULL,
  verse       smallint NOT NULL,
  word        smallint NOT NULL,  -- 1-based position in the verse, as in entries.word_start
  text        text     NOT NULL,  -- consonants, as in entries.text
  lemma       text     NOT NULL,  -- augmented Strong's number, e.g. 1254a
  lemma_he    text     NOT NULL,  -- the dictionary form, e.g. ברא
  root        text     NOT NULL,  -- the BDB root (shoresh); for primitive words, the word itself
  root_listed boolean  NOT NULL,  -- false when root is the word itself
  pos         text     NOT NULL,  -- part of speech (V verb, N noun, Np proper noun …)
  gloss       text     NOT NULL,
  PRIMARY KEY (book_order, chapter, verse, word)
);
