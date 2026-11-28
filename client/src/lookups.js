// Shared option lists for dropdowns. Fields that vary between institutions use
// OptionField (a dropdown you can also type into), so an unusual value or a
// value already saved in the database is never lost.

export const TITLES = ['Mr', 'Mrs', 'Miss', 'Ms', 'Dr', 'Prof', 'Rev', 'Pastor', 'Hon.'];
export const GENDERS = ['Male', 'Female'];

export const NATIONALITIES = [
  'Zambian', 'Zimbabwean', 'Malawian', 'Tanzanian', 'Congolese (DRC)', 'Mozambican', 'Angolan',
  'Namibian', 'Botswana', 'South African', 'Kenyan', 'Ugandan', 'Rwandan', 'Nigerian', 'Ghanaian',
  'Indian', 'Chinese', 'British', 'American', 'Other',
];

export const ACADEMIC_RANKS = [
  'Graduate Teaching Assistant', 'Assistant Lecturer', 'Lecturer', 'Senior Lecturer',
  'Associate Professor', 'Professor', 'Not applicable',
];

export const POSITIONS = [
  'Lecturer', 'Head of Department', 'Dean', 'Principal', 'Vice Principal', 'Registrar', 'Deputy Registrar',
  'Accountant', 'Bursar', 'Examinations Officer', 'Librarian', 'Administrator', 'Secretary', 'Receptionist',
  'ICT Officer', 'Student Welfare Officer', 'Security Officer', 'Driver', 'Cleaner', 'Other',
];

export const EMPLOYMENT_MODES = ['Full-time', 'Part-time', 'Contract', 'Temporary', 'Volunteer'];

export const STUDY_LEVELS = [
  'Certificate', 'Diploma', 'Advanced Diploma', "Bachelor's Degree", 'Postgraduate Diploma',
  "Master's Degree", 'Doctorate (PhD)', 'Other',
];

export const DISABILITIES = ['None', 'Visual impairment', 'Hearing impairment', 'Physical disability', 'Albinism', 'Other'];

export const SEMESTERS = ['Semester 1', 'Semester 2', 'Semester 3', 'Full Year'];
export const YEARS_OF_STUDY = [1, 2, 3, 4, 5, 6];
export const STUDENT_STATUSES = ['Active', 'Graduated', 'Deferred', 'Withdrawn', 'Suspended', 'Completed'];

/** Calendar years around now, as strings, for graduation-year style fields. */
export function nearbyYears(back = 2, forward = 8) {
  const y = new Date().getFullYear();
  return Array.from({ length: back + forward + 1 }, (_, i) => String(y - back + i));
}

// Standard assessment names. Keep in step with DEFAULT_COLUMNS in
// server/routes/markSheet.js so the mark sheet and the per-student editor
// use identical names (the sheet matches components by name).
export const ASSESSMENT_NAMES = ['Test 1', 'Test 2', 'Test 3', 'Assignment 1', 'Assignment 2', 'Assignment 3', 'Mock Exam'];
