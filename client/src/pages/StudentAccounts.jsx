import React, { useEffect, useState, useCallback } from 'react';
import {
  Box, Typography, Paper, Button, TextField, Autocomplete, Alert, Table, TableHead, TableRow,
  TableCell, TableBody, Grid, CircularProgress,
} from '@mui/material';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import GroupAddIcon from '@mui/icons-material/GroupAdd';
import DownloadIcon from '@mui/icons-material/Download';
import PrintIcon from '@mui/icons-material/Print';
import api from '../api';

const PW_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
function suggestPassword() {
  const bytes = new Uint32Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => PW_CHARS[b % PW_CHARS.length]).join('');
}

export default function StudentAccounts() {
  const [status, setStatus] = useState(null);
  const [options, setOptions] = useState([]);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState(null);
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulk, setBulk] = useState(null);

  const loadStatus = useCallback(() => {
    api.get('/students/login-status').then((r) => setStatus(r.data)).catch(() => {});
  }, []);
  useEffect(() => { loadStatus(); }, [loadStatus]);

  useEffect(() => {
    const t = setTimeout(() => {
      api.get('/students/without-login', { params: { search } }).then((r) => setOptions(r.data)).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [search, status]);

  async function createOne() {
    setErr(''); setMsg('');
    try {
      const res = await api.post(`/students/${picked.id}/create-login`, { password });
      setMsg(`Login created. Username: ${res.data.username}   Password: ${password}   — please note it down; it is not shown again.`);
      setPicked(null); setPassword(''); setSearch('');
      loadStatus();
    } catch (e) {
      setErr(e.response?.data?.error || 'Could not create the login.');
    }
  }

  async function createAll() {
    if (!window.confirm(`Create a login for each of the ${status.withoutLogin} students who don't have one? Each gets a temporary password and must choose their own the first time they sign in.`)) return;
    setErr(''); setMsg(''); setBulkBusy(true);
    try {
      const res = await api.post('/students/bulk-create-logins', {});
      setBulk(res.data);
      loadStatus();
    } catch (e) {
      setErr(e.response?.data?.error || 'Could not create the logins.');
    } finally { setBulkBusy(false); }
  }

  function downloadCsv() {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Student ID', 'Name', 'Programme', 'Username', 'Temporary password'],
      ...bulk.created.map((c) => [c.student_id, c.name, c.program, c.username, c.password])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' }));
    a.download = 'student-logins.csv';
    document.body.appendChild(a); a.click(); a.remove();
  }

  return (
    <Box>
      <style>{'@media print { body * { visibility: hidden } .print-area, .print-area * { visibility: visible } .print-area { position: absolute; left: 0; top: 0; width: 100% } }'}</style>
      <Typography variant="h5" fontWeight={700} sx={{ mb: 0.5 }}>Student Accounts</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        A student signs in with their Student ID as the username. Create their login here so they can see their
        profile, fees and published results.
      </Typography>

      {status && (
        <Grid container spacing={2} sx={{ mb: 2 }}>
          {[['Active students', status.total], ['With a login', status.withLogin], ['Without a login', status.withoutLogin]].map(([label, n]) => (
            <Grid item xs={4} md={3} key={label}>
              <Paper sx={{ p: 2 }}><Typography variant="h5" fontWeight={700}>{n}</Typography><Typography variant="body2" color="text.secondary">{label}</Typography></Paper>
            </Grid>
          ))}
        </Grid>
      )}

      {msg && <Alert severity="success" sx={{ mb: 2, wordBreak: 'break-word' }} onClose={() => setMsg('')}>{msg}</Alert>}
      {err && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr('')}>{err}</Alert>}

      <Paper sx={{ p: 3, mb: 2, maxWidth: 720 }}>
        <Typography fontWeight={600} sx={{ mb: 1.5 }}>Create a login for one student</Typography>
        <Autocomplete
          options={options} value={picked} onChange={(_e, v) => setPicked(v)}
          inputValue={search} onInputChange={(_e, v, reason) => { if (reason === 'input') setSearch(v); }}
          getOptionLabel={(o) => `${o.first_name} ${o.surname} (${o.student_id})`}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          noOptionsText="No student without a login matches"
          renderInput={(p) => <TextField {...p} label="Student (type a name or Student ID)" />}
        />
        <Box sx={{ display: 'flex', gap: 1, mt: 2, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <TextField label="Password" value={password} onChange={(e) => setPassword(e.target.value)} sx={{ minWidth: 240 }}
            helperText="At least 6 characters. Tell the student directly." />
          <Button sx={{ mt: 1 }} onClick={() => setPassword(suggestPassword())}>Suggest one</Button>
          <Button variant="contained" startIcon={<PersonAddIcon />} sx={{ mt: 1 }} onClick={createOne} disabled={!picked || password.length < 6}>
            Create login
          </Button>
        </Box>
      </Paper>

      <Paper sx={{ p: 3, maxWidth: 720, mb: 2 }}>
        <Typography fontWeight={600} sx={{ mb: 0.5 }}>Create logins for everyone at once</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Gives every active student who has no login a random temporary password. You then download or print the
          list to hand out. Students are made to choose their own password the first time they sign in.
          With a few hundred students this can take up to a minute.
        </Typography>
        <Button variant="contained" startIcon={bulkBusy ? <CircularProgress size={18} color="inherit" /> : <GroupAddIcon />}
          onClick={createAll} disabled={bulkBusy || !status || status.withoutLogin === 0}>
          {bulkBusy ? 'Creating…' : status ? `Create ${status.withoutLogin} login${status.withoutLogin === 1 ? '' : 's'}` : 'Create logins'}
        </Button>
      </Paper>

      {bulk && (
        <Paper sx={{ p: 3 }}>
          <Alert severity="warning" sx={{ mb: 2 }}>
            <strong>Save this list now.</strong> The passwords are shown only once — they are not stored anywhere you can
            look them up later (you could only reset them one by one).
          </Alert>
          <Box sx={{ display: 'flex', gap: 1, mb: 2 }}>
            <Button variant="outlined" startIcon={<DownloadIcon />} onClick={downloadCsv} disabled={!bulk.created.length}>Download CSV</Button>
            <Button variant="outlined" startIcon={<PrintIcon />} onClick={() => window.print()} disabled={!bulk.created.length}>Print</Button>
          </Box>
          <Box className="print-area">
            <Typography fontWeight={600} sx={{ mb: 1 }}>
              {bulk.created.length} login{bulk.created.length === 1 ? '' : 's'} created
              {bulk.skipped.length ? ` · ${bulk.skipped.length} skipped` : ''}
            </Typography>
            <Table size="small">
              <TableHead>
                <TableRow><TableCell>Student</TableCell><TableCell>Programme</TableCell><TableCell>Username</TableCell><TableCell>Temporary password</TableCell></TableRow>
              </TableHead>
              <TableBody>
                {bulk.created.map((c) => (
                  <TableRow key={c.username}>
                    <TableCell>{c.name}</TableCell>
                    <TableCell>{c.program}</TableCell>
                    <TableCell>{c.username}</TableCell>
                    <TableCell sx={{ fontFamily: 'monospace', fontSize: 15 }}>{c.password}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {bulk.skipped.length > 0 && (
              <Alert severity="info" sx={{ mt: 2 }}>
                Skipped: {bulk.skipped.slice(0, 8).map((s) => `${s.student} (${s.reason})`).join('; ')}
                {bulk.skipped.length > 8 ? ` …and ${bulk.skipped.length - 8} more` : ''}
              </Alert>
            )}
          </Box>
        </Paper>
      )}
    </Box>
  );
}
