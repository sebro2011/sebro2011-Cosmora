import test from 'node:test';
import assert from 'node:assert/strict';
import { LABS, LAB_CATEGORIES, filterLabs, labCopy } from '../src/features/beyond/labCatalog.ts';

const slugs = (labs) => labs.map((lab) => lab.slug);

test('Science Labs catalog has stable, unique routes and complete localized copy', () => {
  assert.equal(LABS.length, 17);
  assert.equal(new Set(slugs(LABS)).size, LABS.length);
  for (const lab of LABS) {
    assert.ok(lab.slug.length > 0, `missing slug for ${lab.title.en}`);
    assert.ok(
      LAB_CATEGORIES.some((option) => option.id === lab.category),
      `unknown category for ${lab.slug}`,
    );
    for (const lang of ['en', 'si', 'ta']) {
      assert.ok(labCopy(lab.title, lang).length > 0, `${lab.slug} title missing in ${lang}`);
      assert.ok(labCopy(lab.description, lang).length > 0, `${lab.slug} description missing in ${lang}`);
    }
  }
});

test('category filters return only labs in the selected subject', () => {
  for (const option of LAB_CATEGORIES) {
    const expected = option.id === 'all' ? LABS : LABS.filter((lab) => lab.category === option.id);
    assert.deepEqual(slugs(filterLabs('', option.id)), slugs(expected), option.id);
  }
  assert.deepEqual(slugs(filterLabs('gravity', 'physics')), ['gravity']);
  assert.deepEqual(filterLabs('Gravity Lab', 'cosmos'), []);
});

test('search matches English, Sinhala and Tamil without requiring a route change', () => {
  assert.deepEqual(slugs(filterLabs('  N-BODY  ', 'all')), ['universe']);
  assert.deepEqual(slugs(filterLabs('ගුරුත්ව පරීක්ෂණය', 'all')), ['gravity']);
  assert.deepEqual(slugs(filterLabs('கருந்துளைகள்', 'all')), ['black-hole']);
  assert.deepEqual(slugs(filterLabs('telescope', 'all')), ['telescope']);
  assert.deepEqual(filterLabs('not-a-real-experiment', 'all'), []);
});
