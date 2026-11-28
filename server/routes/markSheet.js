const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { logAction } = require('../audit');
const { recompute } = require('../lib/resultsCalc');
const { notifyStudent } = require('../lib/notifications');
const {
  RESULTS_ENTRY_ROLES, RESULTS_APPROVAL_ROLES, COURSE_REGISTRATION_ROLES, SUPER_ADMIN, LECTURER,
} = require('../lib/roles');

// Mounted at /api/results *before* the per-result routes in results.js, so
// "/sheet" etc. are never mistaken for a result id.
const router = express.Router();
router.use(requireAuth);

const SHEET_ROLES = [...new Set([...RESULTS_ENTRY_ROLES, ...RESULTS_APPROVAL_ROLES])];
const ENROLL_ROLES = [...new Set([...RESULTS_ENTRY_ROLES, ...COURSE_REGISTRATION_ROLES])];
const DEFAULT_COLUMNS = ['Test 1', 'Test 2', 'Test 3', 'Assignment 1', 'Assignment 2', 'Assignment 3', 'Mock Exam'];

function getCourse(id) {
  return db.prepare(`
    SELECT c.*, p.name AS programme_name, u.full_name AS lecturer_name, u.username AS lecturer_username
    FROM courses c
    LEFT JOIN programmes p ON p.id = c.programme_id
    LEFT JOIN users u ON u.id = c.lecturer_user_id
    WHERE c.id = ?
  `).get(id);
}

/** A Lecturer may only work on courses assigned to them; other roles may open any course. */
function courseAccessError(user, course) {
  if (!course) return { status: 404, error: 'Course not found' };
  if (user.role === LECTURER && course.lecturer_user_id !== user.id) {
    return { status: 403, error: 'This course is not assigned to you. Ask an administrator to set you as its lecturer on the Courses page.' };
  }
  return null;
}

// Academic year / semester are optional on a result; normalise "not set" to ''
// so they can be compared reliably in SQL.
function period(src) {
  return { ay: String(src.academic_year || '').trim(), sem: String(src.semester || '').trim() };
}

// Results created before courses were selectable have no course_id, only the
// typed course name — match those by name so they still appear on the sheet.
const RESULT_MATCH = `(r.course_id = @cid OR (r.course_id IS NULL AND r.course_name = @cname))
  AND COALESCE(r.academic_year, '') = @ay AND COALESCE(r.semester, '') = @sem`;

router.get('/sheet-courses', requireRole(...SHEET_ROLES), (req, res) => {
  const where = ["c.status = 'Active'"];
  const params = {};
  if (req.user.role === LECTURER) { where.push('c.lecturer_user_id = @uid'); params.uid = req.user.id; }
  const rows = db.prepare(`
    SELECT c.id, c.course_code, c.course_name, c.year_of_study, c.semester,
           p.name AS programme_name, u.full_name AS lecturer_name
    FROM courses c
    LEFT JOIN programmes p ON p.id = c.programme_id
    LEFT JOIN users u ON u.id = c.lecturer_user_id
    WHERE ${where.join(' AND ')}
    ORDER BY c.course_code
  `).all(params);
  res.json(rows);
});

router.get('/sheet', requireRole(...SHEET_ROLES), (req, res) => {
  const course = getCourse(req.query.course_id);
  const denied = courseAccessError(req.user, course);
  if (denied) return res.status(denied.status).json({ error: denied.error });
  const { ay, sem } = period(req.query);
  const p = { cid: course.id, cname: course.course_name, ay, sem };

  const students = db.prepare(`
    SELECT s.id, s.student_id AS student_number, s.first_name, s.middle_name, s.surname, s.program
    FROM students s
    WHERE s.id IN (
      SELECT sc.student_id FROM student_courses sc
      WHERE sc.course_id = @cid
        AND COALESCE(NULLIF(sc.academic_year, ''), @ay) = @ay
        AND COALESCE(NULLIF(sc.semester, ''), @sem) = @sem
      UNION
      SELECT r.student_id FROM results r WHERE ${RESULT_MATCH}
    )
    ORDER BY s.surname, s.first_name
  `).all(p);

  const results = db.prepare(`SELECT r.* FROM results r WHERE ${RESULT_MATCH}`).all(p);
  const resultByStudent = new Map(results.map((r) => [r.student_id, r]));

  const componentsByResult = new Map();
  const extraColumns = [];
  if (results.length) {
    const ids = results.map((r) => r.id).join(',');
    db.prepare(`SELECT result_id, component_name, score FROM assessment_components WHERE result_id IN (${ids}) ORDER BY id`)
      .all().forEach((c) => {
        if (!componentsByResult.has(c.result_id)) componentsByResult.set(c.result_id, {});
        componentsByResult.get(c.result_id)[c.component_name] = c.score;
        if (!DEFAULT_COLUMNS.includes(c.component_name) && !extraColumns.includes(c.component_name)) {
          extraColumns.push(c.component_name);
        }
      });
  }

  const counts = {};
  const rows = students.map((s) => {
    const r = resultByStudent.get(s.id);
    if (r) counts[r.status] = (counts[r.status] || 0) + 1;
    return {
      student_id: s.id,
      student_number: s.student_number,
      name: [s.first_name, s.middle_name, s.surname].filter(Boolean).join(' '),
      program: s.program,
      result_id: r ? r.id : null,
      status: r ? r.status : null,
      components: r ? (componentsByResult.get(r.id) || {}) : {},
      exam_score: r ? r.exam_score : null,
      ca_total: r ? r.ca_total : null,
      final_mark: r ? r.final_mark : null,
      grade: r ? r.grade : null,
    };
  });

  res.json({
    course: {
      id: course.id, course_code: course.course_code, course_name: course.course_name,
      programme_name: course.programme_name, lecturer_name: course.lecturer_name,
      year_of_study: course.year_of_study,
    },
    academic_year: ay, semester: sem,
    columns: [...DEFAULT_COLUMNS, ...extraColumns],
    rows, counts,
  });
});

// Save many students' marks in one go. Only Draft rows can be changed (a
// Super Administrator can override), exactly like the per-student editor.
router.put('/sheet', requireRole(...RESULTS_ENTRY_ROLES), (req, res) => {
  const { course_id, rows } = req.body || {};
  const course = getCourse(course_id);
  const denied = courseAccessError(req.user, course);
  if (denied) return res.status(denied.status).json({ error: denied.error });
  if (!Array.isArray(rows)) return res.status(400).json({ error: 'rows must be an array' });
  const { ay, sem } = period(req.body);

  // Validate everything before writing anything, so a typo can't half-save a sheet.
  const problems = [];
  const clean = rows.map((row) => {
    const comps = [];
    (row.components || []).forEach((c) => {
      const name = String(c.component_name || '').trim();
      if (!name || c.score === '' || c.score === null || c.score === undefined) return;
      const score = Number(c.score);
      if (!Number.isFinite(score) || score < 0 || score > 100) problems.push(`Student ${row.student_id}: "${name}" must be a number from 0 to 100`);
      else comps.push({ component_name: name.slice(0, 40), score });
    });
    let exam = null;
    if (row.exam_score !== '' && row.exam_score !== null && row.exam_score !== undefined) {
      exam = Number(row.exam_score);
      if (!Number.isFinite(exam) || exam < 0 || exam > 100) { problems.push(`Student ${row.student_id}: exam mark must be a number from 0 to 100`); exam = null; }
    }
    return { student_id: row.student_id, comps, exam };
  });
  if (problems.length) return res.status(400).json({ error: problems.slice(0, 5).join('; ') });

  const p = { cid: course.id, cname: course.course_name, ay, sem };
  const find = db.prepare(`SELECT r.* FROM results r WHERE r.student_id = @sid AND ${RESULT_MATCH}`);
  const insertResult = db.prepare(`
    INSERT INTO results (student_id, course_id, course_name, academic_year, semester, status, entered_by)
    VALUES (?, ?, ?, ?, ?, 'Draft', ?)
  `);
  const insertComp = db.prepare('INSERT INTO assessment_components (result_id, component_name, score, max_score) VALUES (?, ?, ?, 100)');
  const actor = req.user.full_name || req.user.username;

  let saved = 0; let deleted = 0; const locked = [];
  db.transaction(() => {
    for (const row of clean) {
      const hasData = row.comps.length > 0 || row.exam !== null;
      const existing = find.get({ ...p, sid: row.student_id });
      let id;
      if (!existing) {
        if (!hasData) continue;
        id = insertResult.run(row.student_id, course.id, course.course_name, ay || null, sem || null, actor).lastInsertRowid;
      } else {
        if (existing.status !== 'Draft' && req.user.role !== SUPER_ADMIN) { locked.push(row.student_id); continue; }
        if (!hasData && existing.status === 'Draft') {
          db.prepare('DELETE FROM results WHERE id = ?').run(existing.id); // components cascade
          deleted++;
          continue;
        }
        id = existing.id;
        db.prepare('DELETE FROM assessment_components WHERE result_id = ?').run(id);
        if (!existing.course_id) db.prepare('UPDATE results SET course_id = ? WHERE id = ?').run(course.id, id);
      }
      row.comps.forEach((c) => insertComp.run(id, c.component_name, c.score));
      recompute(id, row.exam);
      saved++;
    }
  })();

  logAction(req, 'SAVE_SHEET', 'results', null, { course_id: course.id, course: course.course_code, saved, deleted });
  res.json({ saved, deleted, locked });
});

const ACTIONS = {
  submit: { from: ['Draft'], to: 'Submitted', roles: RESULTS_ENTRY_ROLES, stamp: ['submitted_by', 'submitted_at'] },
  approve: { from: ['Submitted'], to: 'Approved', roles: RESULTS_APPROVAL_ROLES, stamp: ['approved_by', 'approved_at'] },
  publish: { from: ['Approved'], to: 'Published', roles: RESULTS_APPROVAL_ROLES, stamp: ['published_by', 'published_at'] },
  lock: { from: ['Published'], to: 'Locked', roles: RESULTS_APPROVAL_ROLES, stamp: ['locked_by', 'locked_at'] },
  // "Verify" can also mean "found a mistake": send it back to the lecturer.
  return: { from: ['Submitted', 'Approved'], to: 'Draft', roles: RESULTS_APPROVAL_ROLES, clear: ['submitted_by', 'submitted_at', 'approved_by', 'approved_at'] },
};

// Move a whole course's results (or just the ticked ones) one step along the
// workflow. Unlike the per-student buttons, this never "force-moves" a row
// that isn't in the right stage — even for a Super Administrator — because a
// bulk "approve all" must not quietly un-publish anything.
router.post('/bulk-transition', (req, res) => {
  const { course_id, action, result_ids } = req.body || {};
  const def = ACTIONS[action];
  if (!def) return res.status(400).json({ error: 'Unknown action' });
  if (!def.roles.includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to perform this action' });
  const course = getCourse(course_id);
  const denied = courseAccessError(req.user, course);
  if (denied) return res.status(denied.status).json({ error: denied.error });
  const { ay, sem } = period(req.body);

  let rows = db.prepare(`
    SELECT r.*, s.first_name, s.surname, s.student_id AS student_number
    FROM results r JOIN students s ON s.id = r.student_id
    WHERE ${RESULT_MATCH}
  `).all({ cid: course.id, cname: course.course_name, ay, sem });
  if (Array.isArray(result_ids) && result_ids.length) rows = rows.filter((r) => result_ids.includes(r.id));

  const actor = req.user.full_name || req.user.username;
  const now = new Date().toISOString();
  let changed = 0; let ineligible = 0; const skipped = []; const toNotify = [];

  db.transaction(() => {
    for (const r of rows) {
      if (!def.from.includes(r.status)) { ineligible++; continue; }
      if (action === 'submit' && r.exam_score === null) {
        skipped.push({ result_id: r.id, student: `${r.first_name} ${r.surname} (${r.student_number})`, reason: 'Exam mark missing — enter it (use 0 if the student did not sit)' });
        continue;
      }
      const sets = ["status = @to", "updated_at = datetime('now')"];
      const params = { id: r.id, to: def.to };
      (def.stamp || []).forEach((f) => { sets.push(`${f} = @${f}`); params[f] = f.endsWith('_by') ? actor : now; });
      (def.clear || []).forEach((f) => sets.push(`${f} = NULL`));
      db.prepare(`UPDATE results SET ${sets.join(', ')} WHERE id = @id`).run(params);
      if (action === 'publish') toNotify.push(r);
      changed++;
    }
  })();

  toNotify.forEach((r) => notifyStudent(r.student_id, 'RESULT_PUBLISHED', `Your result for ${r.course_name} has been published`, 'results', r.id));
  logAction(req, `BULK_${action.toUpperCase()}`, 'results', null, { course_id: course.id, course: course.course_code, changed });
  res.json({ changed, ineligible, skipped });
});

// One click: register every active student of the course's programme (and
// year of study, where both are known) for this course and period, so a
// lecturer isn't stuck with an empty sheet waiting on the Registrar.
router.post('/sheet/enroll', requireRole(...ENROLL_ROLES), (req, res) => {
  const course = getCourse(req.body && req.body.course_id);
  const denied = courseAccessError(req.user, course);
  if (denied) return res.status(denied.status).json({ error: denied.error });
  if (!course.programme_name) {
    return res.status(400).json({ error: 'This course has no programme set, so there is no class list to register. Set its programme on the Courses page.' });
  }
  const { ay, sem } = period(req.body);

  const params = [course.programme_name];
  let yearClause = '';
  if (course.year_of_study) { yearClause = 'AND (s.year_of_study IS NULL OR s.year_of_study = ?)'; params.push(course.year_of_study); }
  const students = db.prepare(`SELECT s.id FROM students s WHERE s.status = 'Active' AND s.program = ? ${yearClause}`).all(...params);

  const already = db.prepare(`
    SELECT 1 FROM student_courses sc WHERE sc.student_id = @sid AND sc.course_id = @cid
      AND COALESCE(NULLIF(sc.academic_year, ''), @ay) = @ay AND COALESCE(NULLIF(sc.semester, ''), @sem) = @sem
  `);
  const insert = db.prepare('INSERT INTO student_courses (student_id, course_id, academic_year, semester) VALUES (?, ?, ?, ?)');
  let added = 0;
  db.transaction(() => {
    students.forEach((s) => {
      if (already.get({ sid: s.id, cid: course.id, ay, sem })) return;
      insert.run(s.id, course.id, ay || null, sem || null);
      added++;
    });
  })();
  logAction(req, 'ENROLL_CLASS', 'courses', course.id, { course: course.course_code, added });
  res.json({ added, total: students.length });
});

// Same rule as the bulk "submit": an exam mark must exist before a single
// result is submitted from a student's own page too.
router.put('/:id/submit', requireRole(...RESULTS_ENTRY_ROLES), (req, res, next) => {
  const r = db.prepare('SELECT exam_score FROM results WHERE id = ?').get(req.params.id);
  if (r && r.exam_score === null) {
    return res.status(409).json({ error: 'The exam mark is missing — enter it (use 0 if the student did not sit) before submitting.' });
  }
  next();
});

module.exports = router;
