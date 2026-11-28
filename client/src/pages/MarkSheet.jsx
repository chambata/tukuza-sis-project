import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Box, Typography, Paper, TextField, MenuItem, Button, Chip, Alert, Table, TableHead, TableRow,
  TableCell, TableBody, TableContainer, Checkbox, Dialog, DialogTitle, DialogContent, DialogActions,
  Tooltip,
} from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import AddIcon from '@mui/icons-material/Add';
import DownloadIcon from '@mui/icons-material/Download';
import GroupAddIcon from '@mui/icons-material/GroupAdd';
import api from '../api';
import { useAuth } from '../AuthContext.jsx';
import { RESULTS_ENTRY_ROLES, RESULTS_APPROVAL_ROLES } from '../roles.js';
import { SEMESTERS } from '../lookups.js';

const EXAM = '__exam__';
const STATUS_COLOR = { Draft: 'default', Submitted: 'info', Approved: 'primary', Published: 'success', Locked: 'secondary' };
const STATUSES = ['Draft', 'Submitted', 'Approved', 'Published', 'Locked'];

const ACTIONS = [
  { key: 'submit', label: 'Submit for verification', from: ['Draft'], roles: RESULTS_ENTRY_ROLES, color: 'primary', done: 'submitted',
    confirm: 'Submit these marks for verification? You will not be able to edit them unless the Examinations Officer sends them back.' },
  { key: 'return', label: 'Return to lecturer', from: ['Submitted', 'Approved'], roles: RESULTS_APPROVAL_ROLES, color: 'warning', done: 'returned to the lecturer',
    confirm: 'Send these results back to the lecturer for correction?' },
  { key: 'approve', label: 'Approve', from: ['Submitted'], roles: RESULTS_APPROVAL_ROLES, color: 'primary', done: 'approved' },
  { key: 'publish', label: 'Publish to students', from: ['Approved'], roles: RESULTS_APPROVAL_ROLES, color: 'success', done: 'published',
    confirm: 'Publish these results? Students will be able to see them straight away.' },
  { key: 'lock', label: 'Lock', from: ['Published'], roles: RESULTS_APPROVAL_ROLES, color: 'inherit', done: 'locked',
    confirm: 'Lock these results? They can no longer be changed (only a Super Administrator can reverse this).' },
];

const toStr = (v) => (v === null || v === undefined ? '' : String(v));
const isBad = (v) => v !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 100);

function calc(g) {
  const comps = Object.values(g.comps);
  const ca = comps.reduce((t, v) => t + (v !== '' && Number.isFinite(Number(v)) ? Number(v) : 0), 0);
  const hasExam = g.exam !== '' && Number.isFinite(Number(g.exam));
  return { ca, any: hasExam || comps.some((v) => v !== ''), hasExam, final: ca + (hasExam ? Number(g.exam) : 0) };
}

function gradeFor(final, scales) {
  if (!scales.length) return '—';
  const sorted = [...scales].sort((a, b) => b.min_score - a.min_score);
  const hit = sorted.find((s) => final >= s.min_score);
  return hit ? hit.grade : sorted[sorted.length - 1].grade;
}

function ScoreInput({ value, onChange, onKeyDown, onPaste, disabled, r, c }) {
  const bad = isBad(value);
  return (
    <Box
      component="input"
      data-r={r} data-c={c}
      value={value} disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown} onPaste={onPaste}
      inputMode="decimal"
      sx={{
        width: 58, p: '5px 4px', textAlign: 'center', fontSize: 14, borderRadius: 1, outline: 'none',
        border: '1px solid', borderColor: bad ? 'error.main' : 'divider',
        bgcolor: disabled ? 'action.hover' : bad ? 'error.light' : 'background.paper',
        '&:focus': { borderColor: 'primary.main', boxShadow: (t) => `0 0 0 1px ${t.palette.primary.main}` },
      }}
    />
  );
}

export default function MarkSheet() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const canEdit = RESULTS_ENTRY_ROLES.includes(user?.role);
  const canVerify = RESULTS_APPROVAL_ROLES.includes(user?.role);

  const [courses, setCourses] = useState([]);
  const [years, setYears] = useState([]);
  const [scales, setScales] = useState([]);
  const [courseId, setCourseId] = useState(params.get('course') ? Number(params.get('course')) : '');
  const [year, setYear] = useState(params.get('year') || '');
  const [semester, setSemester] = useState(params.get('sem') || '');

  const [sheet, setSheet] = useState(null);
  const [grid, setGrid] = useState({});
  const [dirty, setDirty] = useState(new Set());
  const [extraCols, setExtraCols] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [details, setDetails] = useState([]);
  const [colDialog, setColDialog] = useState(false);
  const [newCol, setNewCol] = useState('');

  useEffect(() => {
    api.get('/results/sheet-courses').then((r) => setCourses(r.data)).catch(() => {});
    api.get('/grade-scales').then((r) => setScales(r.data)).catch(() => {});
    api.get('/academic-years').then((r) => {
      setYears(r.data);
      setYear((y) => y || (r.data.find((a) => a.is_current) || r.data[0] || {}).label || '');
    }).catch(() => {});
  }, []);

  const loadSheet = useCallback(async () => {
    if (!courseId || !semester) { setSheet(null); return; }
    setLoading(true); setError('');
    try {
      const res = await api.get('/results/sheet', { params: { course_id: courseId, academic_year: year, semester } });
      const g = {};
      res.data.rows.forEach((r) => {
        g[r.student_id] = {
          comps: Object.fromEntries(Object.entries(r.components).map(([k, v]) => [k, toStr(v)])),
          exam: toStr(r.exam_score),
        };
      });
      setSheet(res.data); setGrid(g); setDirty(new Set()); setSelected(new Set()); setExtraCols([]);
    } catch (err) {
      setSheet(null);
      setError(err.response?.data?.error || 'Could not load this mark sheet.');
    } finally { setLoading(false); }
  }, [courseId, year, semester]);

  useEffect(() => { loadSheet(); }, [loadSheet]);

  function chooseCourse(id) {
    if (dirty.size && !window.confirm('You have unsaved marks. Switch course and discard them?')) return;
    setCourseId(id); setInfo(''); setDetails([]);
    const c = courses.find((x) => String(x.id) === String(id));
    if (c && c.semester && SEMESTERS.includes(c.semester)) setSemester(c.semester);
    else if (!semester) setSemester('Semester 1');
  }

  const columns = useMemo(() => {
    const base = sheet ? sheet.columns : [];
    return [...base, ...extraCols.filter((c) => !base.includes(c))];
  }, [sheet, extraCols]);
  const cellCols = useMemo(() => [...columns, EXAM], [columns]);

  const isEditable = (row) => canEdit && (row.status === null || row.status === 'Draft');

  function setCell(studentId, col, value) {
    setGrid((prev) => {
      const g = prev[studentId] || { comps: {}, exam: '' };
      return { ...prev, [studentId]: col === EXAM ? { ...g, exam: value } : { ...g, comps: { ...g.comps, [col]: value } } };
    });
    setDirty((d) => new Set(d).add(studentId));
  }

  function focusCell(r, c) {
    const el = document.querySelector(`input[data-r="${r}"][data-c="${c}"]:not(:disabled)`);
    if (el) { el.focus(); el.select(); }
  }
  function onKeyDown(e, r, c) {
    if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); focusCell(r + 1, c); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusCell(r - 1, c); }
  }

  // Pasting several cells copied from Excel fills the grid downwards/across from
  // the cell you pasted into. A single value pastes normally.
  function onPaste(e, r, c) {
    const text = e.clipboardData.getData('text');
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const matrix = text.replace(/\r/g, '').split('\n').filter((l) => l.length).map((l) => l.split('\t'));
    const touched = [];
    setGrid((prev) => {
      const next = { ...prev };
      matrix.forEach((line, dr) => {
        const row = sheet.rows[r + dr];
        if (!row || !isEditable(row)) return;
        const base = next[row.student_id] || { comps: {}, exam: '' };
        const g = { comps: { ...base.comps }, exam: base.exam };
        line.forEach((cell, dc) => {
          const col = cellCols[c + dc];
          if (col === undefined) return;
          if (col === EXAM) g.exam = cell.trim(); else g.comps[col] = cell.trim();
        });
        next[row.student_id] = g; touched.push(row.student_id);
      });
      return next;
    });
    setDirty((d) => new Set([...d, ...matrix.map((_, dr) => sheet.rows[r + dr]).filter((x) => x && isEditable(x)).map((x) => x.student_id)]));
  }

  async function save() {
    setError(''); setInfo(''); setDetails([]);
    const rows = sheet.rows.filter((r) => dirty.has(r.student_id) && isEditable(r)).map((r) => {
      const g = grid[r.student_id] || { comps: {}, exam: '' };
      return {
        student_id: r.student_id,
        components: Object.entries(g.comps).filter(([, v]) => v !== '').map(([component_name, score]) => ({ component_name, score })),
        exam_score: g.exam === '' ? null : g.exam,
      };
    });
    const bad = rows.find((r) => r.components.some((c) => isBad(String(c.score))) || (r.exam_score !== null && isBad(String(r.exam_score))));
    if (bad) { setError('Some marks are not valid (each must be a number from 0 to 100). They are outlined in red.'); return false; }
    try {
      const res = await api.put('/results/sheet', { course_id: courseId, academic_year: year, semester, rows });
      await loadSheet();
      setInfo(`Saved ${res.data.saved} student${res.data.saved === 1 ? '' : 's'}.`);
      return true;
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save the marks.');
      return false;
    }
  }

  const eligible = (a) => (sheet ? sheet.rows.filter((r) => r.status && a.from.includes(r.status) && (selected.size === 0 || selected.has(r.result_id))).length : 0);

  async function runAction(a) {
    setError(''); setInfo(''); setDetails([]);
    if (dirty.size) {
      if (a.key !== 'submit') { setError('Save your changes first.'); return; }
      if (!(await save())) return;
    }
    if (a.confirm && !window.confirm(a.confirm)) return;
    try {
      const res = await api.post('/results/bulk-transition', {
        course_id: courseId, academic_year: year, semester, action: a.key,
        result_ids: selected.size ? [...selected] : undefined,
      });
      setInfo(`${res.data.changed} result${res.data.changed === 1 ? '' : 's'} ${a.done}.`);
      setDetails(res.data.skipped.map((s) => `${s.student}: ${s.reason}`));
      await loadSheet();
    } catch (err) {
      setError(err.response?.data?.error || 'That action failed.');
    }
  }

  async function enrol() {
    setError(''); setInfo('');
    try {
      const res = await api.post('/results/sheet/enroll', { course_id: courseId, academic_year: year, semester });
      setInfo(`Registered ${res.data.added} student${res.data.added === 1 ? '' : 's'} for this course.`);
      await loadSheet();
    } catch (err) { setError(err.response?.data?.error || 'Could not register students.'); }
  }

  function addColumn() {
    const name = newCol.trim().slice(0, 40);
    if (!name) return;
    if (!columns.some((c) => c.toLowerCase() === name.toLowerCase())) setExtraCols((c) => [...c, name]);
    setNewCol(''); setColDialog(false);
  }

  function downloadCsv() {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['Student ID', 'Name', ...columns, 'Course Work Total', 'Exam', 'Final', 'Grade', 'Status'];
    const lines = sheet.rows.map((r) => {
      const g = grid[r.student_id] || { comps: {}, exam: '' }; const c = calc(g);
      return [r.student_number, r.name, ...columns.map((col) => g.comps[col] ?? ''), c.any ? c.ca : '', g.exam, c.hasExam ? c.final : '', c.hasExam ? gradeFor(c.final, scales) : '', r.status || ''];
    });
    const csv = [head, ...lines].map((l) => l.map(esc).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
    a.download = `${sheet.course.course_code}-${year}-${semester}.csv`.replace(/[\s/]+/g, '_');
    document.body.appendChild(a); a.click(); a.remove();
  }

  const allSelectable = sheet ? sheet.rows.filter((r) => r.result_id) : [];
  const course = courses.find((c) => String(c.id) === String(courseId));

  return (
    <Box>
      <Typography variant="h5" fontWeight={700} sx={{ mb: 0.5 }}>Results — Mark Sheet</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Pick a course to enter or review marks for the whole class. Course work total = the sum of all tests,
        assignments and the mock exam; the final mark adds the exam.
      </Typography>

      <Paper sx={{ p: 2, mb: 2, display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
        <TextField select size="small" label="Course" sx={{ minWidth: 360 }} value={courseId}
          onChange={(e) => chooseCourse(e.target.value)}
          helperText={courses.length === 0 ? (user?.role === 'Lecturer' ? 'No courses are assigned to you yet' : 'No courses yet') : ' '}>
          {courses.map((c) => (
            <MenuItem key={c.id} value={c.id}>{c.course_code} — {c.course_name}{c.programme_name ? ` (${c.programme_name})` : ''}</MenuItem>
          ))}
        </TextField>
        <TextField select size="small" label="Academic Year" sx={{ minWidth: 150 }} value={year} onChange={(e) => setYear(e.target.value)} helperText=" ">
          {years.map((y) => <MenuItem key={y.id} value={y.label}>{y.label}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Semester" sx={{ minWidth: 150 }} value={semester} onChange={(e) => setSemester(e.target.value)} helperText=" ">
          {SEMESTERS.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
        </TextField>
      </Paper>

      {courses.length === 0 && user?.role === 'Lecturer' && (
        <Alert severity="info" sx={{ mb: 2 }}>
          No courses are assigned to you yet. Ask an administrator to set you as the lecturer on the Courses page.
        </Alert>
      )}
      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {info && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setInfo('')}>{info}</Alert>}
      {details.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {details.slice(0, 6).map((d, i) => <div key={i}>{d}</div>)}
          {details.length > 6 && <div>…and {details.length - 6} more</div>}
        </Alert>
      )}
      {!courseId && <Typography color="text.secondary">Choose a course above to begin.</Typography>}
      {loading && <Typography color="text.secondary">Loading…</Typography>}

      {sheet && !loading && (
        <>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 1.5 }}>
            <Typography fontWeight={600} sx={{ mr: 1 }}>
              {sheet.course.course_code} — {sheet.course.course_name}
              {sheet.course.lecturer_name ? ` · Lecturer: ${sheet.course.lecturer_name}` : ''}
            </Typography>
            {STATUSES.map((s) => sheet.counts[s] ? <Chip key={s} size="small" color={STATUS_COLOR[s]} label={`${s}: ${sheet.counts[s]}`} /> : null)}
            <Box sx={{ flexGrow: 1 }} />
            {canEdit && <Button size="small" startIcon={<AddIcon />} onClick={() => setColDialog(true)}>Add column</Button>}
            <Button size="small" startIcon={<DownloadIcon />} onClick={downloadCsv} disabled={!sheet.rows.length}>Download CSV</Button>
          </Box>

          {sheet.rows.length === 0 ? (
            <Paper sx={{ p: 3 }}>
              <Typography sx={{ mb: 1.5 }}>
                No students are registered for this course in {year || 'this year'} · {semester} yet.
              </Typography>
              {course?.programme_name && (
                <Button variant="contained" startIcon={<GroupAddIcon />} onClick={enrol}>
                  Register all active {course.programme_name} students
                </Button>
              )}
            </Paper>
          ) : (
            <TableContainer component={Paper} sx={{ maxHeight: '62vh' }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ position: 'sticky', left: 0, zIndex: 3, minWidth: 230, bgcolor: 'background.paper' }}>
                      {canVerify && (
                        <Checkbox size="small" sx={{ p: 0.5, mr: 0.5 }}
                          checked={allSelectable.length > 0 && selected.size === allSelectable.length}
                          indeterminate={selected.size > 0 && selected.size < allSelectable.length}
                          onChange={(e) => setSelected(e.target.checked ? new Set(allSelectable.map((r) => r.result_id)) : new Set())} />
                      )}
                      Student
                    </TableCell>
                    {columns.map((c) => <TableCell key={c} align="center" sx={{ whiteSpace: 'nowrap' }}>{c}</TableCell>)}
                    <TableCell align="center" sx={{ whiteSpace: 'nowrap', fontWeight: 700 }}>Course Work Total</TableCell>
                    <TableCell align="center" sx={{ whiteSpace: 'nowrap' }}>Exam</TableCell>
                    <TableCell align="center" sx={{ whiteSpace: 'nowrap', fontWeight: 700 }}>Final</TableCell>
                    <TableCell align="center">Grade</TableCell>
                    <TableCell align="center">Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {sheet.rows.map((row, r) => {
                    const g = grid[row.student_id] || { comps: {}, exam: '' };
                    const c = calc(g);
                    const editable = isEditable(row);
                    return (
                      <TableRow key={row.student_id} hover selected={dirty.has(row.student_id)}>
                        <TableCell sx={{ position: 'sticky', left: 0, zIndex: 1, bgcolor: 'background.paper', whiteSpace: 'nowrap' }}>
                          {canVerify && row.result_id && (
                            <Checkbox size="small" sx={{ p: 0.5, mr: 0.5 }} checked={selected.has(row.result_id)}
                              onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(row.result_id); else n.delete(row.result_id); return n; })} />
                          )}
                          <Tooltip title={row.student_number}><span>{row.name}</span></Tooltip>
                        </TableCell>
                        {columns.map((col, ci) => (
                          <TableCell key={col} align="center" sx={{ p: '4px 6px' }}>
                            <ScoreInput r={r} c={ci} disabled={!editable} value={g.comps[col] ?? ''}
                              onChange={(v) => setCell(row.student_id, col, v)}
                              onKeyDown={(e) => onKeyDown(e, r, ci)} onPaste={(e) => onPaste(e, r, ci)} />
                          </TableCell>
                        ))}
                        <TableCell align="center" sx={{ fontWeight: 700 }}>{c.any ? c.ca : '—'}</TableCell>
                        <TableCell align="center" sx={{ p: '4px 6px' }}>
                          <ScoreInput r={r} c={columns.length} disabled={!editable} value={g.exam}
                            onChange={(v) => setCell(row.student_id, EXAM, v)}
                            onKeyDown={(e) => onKeyDown(e, r, columns.length)} onPaste={(e) => onPaste(e, r, columns.length)} />
                        </TableCell>
                        <TableCell align="center" sx={{ fontWeight: 700, color: c.final > 100 ? 'error.main' : 'inherit' }}>
                          {c.hasExam ? c.final : '—'}
                        </TableCell>
                        <TableCell align="center">{c.hasExam ? gradeFor(c.final, scales) : '—'}</TableCell>
                        <TableCell align="center">
                          {row.status ? <Chip size="small" color={STATUS_COLOR[row.status]} label={row.status} /> : <Typography variant="caption" color="text.secondary">Not started</Typography>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}

          {sheet.rows.length > 0 && (
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mt: 2 }}>
              {canEdit && (
                <Button variant="contained" startIcon={<SaveIcon />} onClick={save} disabled={dirty.size === 0}>
                  Save marks{dirty.size ? ` (${dirty.size})` : ''}
                </Button>
              )}
              {ACTIONS.filter((a) => a.roles.includes(user?.role)).map((a) => (
                <Button key={a.key} variant="outlined" color={a.color} disabled={eligible(a) === 0 && !(a.key === 'submit' && dirty.size)}
                  onClick={() => runAction(a)}>
                  {a.label} ({eligible(a)})
                </Button>
              ))}
              {canVerify && <Typography variant="caption" color="text.secondary">
                {selected.size ? `${selected.size} ticked — actions apply to ticked students only.` : 'Tick students to act on some of them; with none ticked, actions apply to everyone eligible.'}
              </Typography>}
            </Box>
          )}
          {canEdit && sheet.rows.length > 0 && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
              Tip: press Enter to move down a column. You can copy a column of marks from Excel and paste it into the first cell.
            </Typography>
          )}
        </>
      )}

      <Dialog open={colDialog} onClose={() => setColDialog(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Add a column</DialogTitle>
        <DialogContent>
          <TextField autoFocus fullWidth sx={{ mt: 1 }} label="Column name" placeholder="e.g. Practical, Test 4, Quiz 1"
            value={newCol} onChange={(e) => setNewCol(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') addColumn(); }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setColDialog(false)}>Cancel</Button>
          <Button variant="contained" onClick={addColumn} disabled={!newCol.trim()}>Add</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
