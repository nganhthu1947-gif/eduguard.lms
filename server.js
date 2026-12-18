const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

const BASE_STORAGE = process.env.STORAGE_DIR || (fs.existsSync('/var/data') ? '/var/data' : __dirname);
const DATA_DIR = path.join(BASE_STORAGE, 'data');
const UPLOAD_DIR = path.join(BASE_STORAGE, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function generateStudentCode(users) {
  const existing = new Set((users || []).map(u => u.studentCode).filter(Boolean));
  let code = '';
  do {
    code = 'HS-' + Math.floor(10000 + Math.random() * 90000);
  } while (existing.has(code));
  return code;
}

function readDb() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      let changed = false;
      (db.users || []).forEach(u => {
        if (u.role === 'student' && !u.studentCode) {
          u.studentCode = generateStudentCode(db.users);
          changed = true;
        }
      });
      if (changed) writeDb(db);
      return db;
    }
  } catch (e) {
    console.error('Error reading DB:', e);
  }
  return { users: [], exams: [], submissions: [] };
}

function writeDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

if (!fs.existsSync(DB_FILE)) {
  writeDb({ users: [], exams: [], submissions: [] });
}

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use('/uploads', express.static(UPLOAD_DIR));
const publicDir = fs.existsSync(path.join(__dirname, 'public', 'index.html'))
  ? path.join(__dirname, 'public')
  : __dirname;
app.use(express.static(publicDir));

app.get('/', (req, res) => {
  const candidates = [
    path.join(__dirname, 'public', 'index.html'),
    path.join(__dirname, 'index.html')
  ];
  const found = candidates.find(p => fs.existsSync(p));
  if (found) return res.sendFile(found);
  res.status(404).send('Chưa thấy file index.html. Hãy kiểm tra lại thư mục public/index.html trên GitHub.');
});

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } });

// Health check
app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

// Upload PDF / Word / Audio / Answer Key
app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Chưa có file được tải lên' });
  res.json({
    url: `/uploads/${req.file.filename}`,
    originalName: req.file.originalname
  });
});

// Register Teacher
app.post('/api/auth/register-teacher', (req, res) => {
  const { name, subject, username, password } = req.body || {};
  if (!name || !username || !password) {
    return res.status(400).json({ error: 'Thiếu thông tin bắt buộc' });
  }
  const db = readDb();
  if (db.users.some(u => u.username === username)) {
    return res.status(409).json({ error: 'Tên đăng nhập đã tồn tại' });
  }
  const teacher = {
    id: `t_${Date.now()}`,
    username,
    password,
    name,
    className: subject || 'Giáo viên',
    role: 'teacher'
  };
  db.users.push(teacher);
  writeDb(db);
  res.json({ user: teacher });
});

// Login (Teacher, Parent, or Student)
app.post('/api/auth/login', (req, res) => {
  const { username, password, role } = req.body || {};
  const db = readDb();
  const user = db.users.find(u => u.username === username && u.password === password);
  if (!user) {
    return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu' });
  }
  if (role && user.role !== role) {
    const roleLabel = user.role === 'teacher' ? 'Giáo viên' : user.role === 'parent' ? 'Phụ huynh' : 'Học sinh';
    return res.status(403).json({ error: `Tài khoản này thuộc vai trò ${roleLabel}. Vui lòng chọn đúng tab ${roleLabel}!` });
  }
  res.json({ user });
});

// Sync full state for authenticated user
app.get('/api/state', (req, res) => {
  const { userId, role } = req.query;
  const db = readDb();
  if (role === 'teacher') {
    const myExams = db.exams.filter(e => e.teacherId === userId);
    const myExamIds = new Set(myExams.map(e => e.id));
    res.json({
      users: db.users.filter(u => (u.role === 'student' || u.role === 'parent') && u.teacherId === userId),
      exams: myExams,
      submissions: db.submissions.filter(s => myExamIds.has(s.examId))
    });
  } else if (role === 'parent') {
    const parent = db.users.find(u => u.id === userId && u.role === 'parent');
    const codes = new Set((parent && parent.linkedStudentCodes) || []);
    const linkedStudents = db.users.filter(u => u.role === 'student' && codes.has(u.studentCode));
    const studentIds = new Set(linkedStudents.map(s => s.id));
    const subs = db.submissions.filter(s => studentIds.has(s.studentId));
    const subExamIds = new Set(subs.map(s => s.examId));
    const exams = db.exams.filter(e =>
      subExamIds.has(e.id) || (e.assignedTo || []).some(id => studentIds.has(id))
    );
    res.json({
      users: linkedStudents,
      exams,
      submissions: subs
    });
  } else {
    const assignedExams = db.exams.filter(e => e.status === 'active' && (e.assignedTo || []).includes(userId));
    res.json({
      users: [],
      exams: assignedExams,
      submissions: db.submissions.filter(s => s.studentId === userId)
    });
  }
});

// Create Student (by Teacher)
app.post('/api/students', (req, res) => {
  const { teacherId, name, className, username, password } = req.body || {};
  const db = readDb();
  if (db.users.some(u => u.username === username)) {
    return res.status(409).json({ error: 'Tên đăng nhập đã tồn tại' });
  }
  const student = {
    id: `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    teacherId,
    name,
    className: className || '10A1',
    username,
    password,
    studentCode: generateStudentCode(db.users),
    role: 'student'
  };
  db.users.push(student);
  writeDb(db);
  res.json({ student });
});

app.delete('/api/students/:id', (req, res) => {
  const db = readDb();
  db.users = db.users.filter(u => u.id !== req.params.id);
  writeDb(db);
  res.json({ ok: true });
});

// Create Parent (by Teacher)
app.post('/api/parents', (req, res) => {
  const { teacherId, name, phone, username, password, linkedStudentCodes } = req.body || {};
  const db = readDb();
  if (db.users.some(u => u.username === username)) {
    return res.status(409).json({ error: 'Tên đăng nhập đã tồn tại' });
  }
  const validCodes = Array.isArray(linkedStudentCodes) ? linkedStudentCodes.filter(Boolean) : [];
  const parent = {
    id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    teacherId,
    name,
    phone: phone || '',
    username,
    password,
    linkedStudentCodes: validCodes,
    role: 'parent'
  };
  db.users.push(parent);
  writeDb(db);
  res.json({ parent });
});

app.put('/api/parents/:id/link', (req, res) => {
  const db = readDb();
  const parent = db.users.find(u => u.id === req.params.id && u.role === 'parent');
  if (!parent) return res.status(404).json({ error: 'Không tìm thấy tài khoản phụ huynh' });
  parent.linkedStudentCodes = Array.isArray(req.body.linkedStudentCodes) ? req.body.linkedStudentCodes : [];
  writeDb(db);
  res.json({ parent });
});

app.delete('/api/parents/:id', (req, res) => {
  const db = readDb();
  db.users = db.users.filter(u => u.id !== req.params.id);
  writeDb(db);
  res.json({ ok: true });
});

// Create / Update / Delete Exams
app.post('/api/exams', (req, res) => {
  const db = readDb();
  const exam = req.body;
  db.exams.unshift(exam);
  writeDb(db);
  res.json({ exam });
});

app.put('/api/exams/:id', (req, res) => {
  const db = readDb();
  const idx = db.exams.findIndex(e => e.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Không tìm thấy đề thi' });
  db.exams[idx] = { ...db.exams[idx], ...req.body };
  writeDb(db);
  res.json({ exam: db.exams[idx] });
});

app.delete('/api/exams/:id', (req, res) => {
  const db = readDb();
  db.exams = db.exams.filter(e => e.id !== req.params.id);
  writeDb(db);
  res.json({ ok: true });
});

// Submit Exam & Grade
app.post('/api/submissions', (req, res) => {
  const db = readDb();
  const sub = req.body;
  db.submissions.unshift(sub);
  writeDb(db);
  res.json({ submission: sub });
});

app.put('/api/submissions/:id/grade', (req, res) => {
  const db = readDb();
  const sub = db.submissions.find(s => s.id === req.params.id);
  if (!sub) return res.status(404).json({ error: 'Không tìm thấy bài nộp' });
  sub.questionScores = req.body.questionScores || {};
  sub.teacherFeedback = req.body.teacherFeedback || '';
  sub.isOfficialGraded = true;
  sub.gradedAt = new Date().toISOString();
  writeDb(db);
  res.json({ submission: sub });
});

app.delete('/api/submissions/:id', (req, res) => {
  const db = readDb();
  const before = db.submissions.length;
  db.submissions = db.submissions.filter(s => s.id !== req.params.id);
  if (db.submissions.length === before) {
    return res.status(404).json({ error: 'Không tìm thấy bài nộp' });
  }
  writeDb(db);
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`EduGuard LMS server running at http://localhost:${PORT}`);
});
