const db = require('../db');
const { computeGrade } = require('./grades');

/** Recalculates a result's course-work total, final mark and grade from its components + exam score. */
function recompute(resultId, examScore) {
  const components = db.prepare('SELECT * FROM assessment_components WHERE result_id = ?').all(resultId);
  const caTotal = components.reduce((sum, c) => sum + (c.score || 0), 0);
  const finalMark = caTotal + (examScore || 0);
  const { grade, remark } = computeGrade(finalMark);
  db.prepare(`
    UPDATE results SET ca_total = ?, exam_score = ?, final_mark = ?, grade = ?, remark = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(caTotal, examScore, finalMark, grade, remark, resultId);
}

module.exports = { recompute };
