// Fills the database with sample data for development and Postman testing.
// Run: npm run seed      (WARNING: deletes existing UPTMCares data first)
import '../config/env.js'; // must be first: loads .env
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';
import Department from '../models/Department.js';
import Category from '../models/Category.js';
import Complaint from '../models/Complaint.js';
import Notification from '../models/Notification.js';
import Counter from '../models/Counter.js';
import { ROLES, STATUS } from '../config/constants.js';

const PASSWORDS = {
  admin: 'Admin@123',
  department: 'Dept@1234',
  student: 'Student@123',
  staff: 'Staff@123',
};

const DEPARTMENTS = [
  { key: 'F', name: 'Facilities & Maintenance', email: 'facilities@uptm.edu.my', pic: 'En. Rosli Hamid', picEmail: 'rosli@uptm.edu.my' },
  { key: 'I', name: 'IT Centre', email: 'itcentre@uptm.edu.my', pic: 'Pn. Zarina Yusof', picEmail: 'zarina@uptm.edu.my' },
  { key: 'A', name: 'Academic Affairs', email: 'academic@uptm.edu.my', pic: 'Dr. Azlan Ismail', picEmail: 'azlan@uptm.edu.my' },
  { key: 'H', name: 'Student Affairs', email: 'studentaffairs@uptm.edu.my', pic: 'Pn. Hasnah Omar', picEmail: 'hasnah@uptm.edu.my' },
  { key: 'N', name: 'Finance Office', email: 'finance@uptm.edu.my', pic: 'En. Faizal Rahman', picEmail: 'faizal@uptm.edu.my' },
];

const CATEGORIES = [
  { key: 'F', name: 'Facilities', description: 'Classrooms, labs, air-conditioning, lighting, furniture, parking', dept: 'F' },
  { key: 'I', name: 'IT Services', description: 'Wi-Fi, e-learning portal, student accounts, computer labs', dept: 'I' },
  { key: 'A', name: 'Academic', description: 'Results, timetables, course registration, lecturers', dept: 'A' },
  { key: 'H', name: 'Hostel', description: 'Rooms, water, electricity and safety in student hostels', dept: 'H' },
  { key: 'N', name: 'Finance', description: 'Tuition fees, receipts, refunds, scholarships', dept: 'N' },
  { key: 'C', name: 'Cafeteria', description: 'Food quality, hygiene and pricing at campus cafeterias', dept: 'H', isActive: false },
];

const COMPLAINANTS = [
  { name: 'Nur Aisyah', email: 'nuraisyah@student.uptm.edu.my', role: ROLES.STUDENT, idNumber: 'AM2311000001' },
  { name: 'Muhammad Haziq', email: 'haziq@student.uptm.edu.my', role: ROLES.STUDENT, idNumber: 'AM2311000002' },
  { name: 'Siti Norhaliza', email: 'siti@student.uptm.edu.my', role: ROLES.STUDENT, idNumber: 'AM2311000003' },
  { name: 'Aiman Hakimi', email: 'aiman@student.uptm.edu.my', role: ROLES.STUDENT, idNumber: 'AM2311000004' },
  { name: 'Nurul Izzah', email: 'nurulizzah@student.uptm.edu.my', role: ROLES.STUDENT, idNumber: 'AM2311000005' },
  { name: 'Hafiz Danial', email: 'hafiz@student.uptm.edu.my', role: ROLES.STUDENT, idNumber: 'AM2311000006' },
  { name: 'Dr. Farah Nabilah', email: 'farah@uptm.edu.my', role: ROLES.STAFF, staffType: 'lecturer', idNumber: 'S10021' },
  { name: 'En. Kamarul Azman', email: 'kamarul@uptm.edu.my', role: ROLES.STAFF, staffType: 'admin_staff', idNumber: 'S10045', isActive: false },
];

const TITLES = {
  F: ['Air-conditioning not working in Lab 3, Block B', 'Projector in DK2 flickers during lectures', 'Broken chairs in tutorial room 2',
    'Parking area lighting too dim at night', 'Ceiling leaking in the main corridor', 'Toilet flush broken on level 2', 'Door lock broken at seminar room 1'],
  I: ['Unable to access the e-learning portal', 'Campus Wi-Fi very slow at the library', 'Lab computers cannot log in', 'Student email not receiving messages'],
  A: ['Wrong marks shown in semester result', 'Timetable clash for two core subjects', 'Course registration page shows no sections'],
  H: ['Broken water dispenser at hostel Block C', 'No hot water in hostel Block A', 'Hostel room window cannot be locked'],
  N: ['Tuition fee receipt not updated after payment', 'Refund for dropped subject not received', 'Scholarship deduction shown twice'],
};

// month (0=Jun .. 4=Oct), category key, status code, days to resolve
// R = resolved, X = rejected, P = in progress, A = assigned, S = submitted
const RAW = [
  '0F R3', '0I R2', '0A R6', '0F R4', '0N R5', '0H R3',
  '1F R2', '1F R5', '1I R1', '1I R2', '1A X', '1H R4', '1N R7', '1F R3',
  '2F R4', '2I R3', '2A R5', '2A R8', '2H R2', '2F X', '2N R6',
  '3F R3', '3F R6', '3I R1', '3I R2', '3A R4', '3H R5', '3H R3', '3N R4', '3F R2',
];

// October, matching the web wireframes (day of month, category, status, days, title index)
const OCTOBER = [
  [12, 'F', 'R', 2, 2], [13, 'F', 'X', 0, 0], [14, 'F', 'S', 0, 3], [15, 'I', 'R', 1, 1], [16, 'N', 'A', 0, 0],
  [17, 'F', 'R', 3, 1], [19, 'H', 'P', 0, 0], [19, 'A', 'S', 0, 0], [20, 'I', 'A', 0, 0], [20, 'F', 'P', 0, 0],
];

const at = (y, m, d, h = 9) => new Date(y, m, d, h, 0, 0);
const addDays = (date, n) => new Date(date.getTime() + n * 86400000);

async function seed() {
  await connectDB(process.env.MONGO_URI);
  console.log('Clearing old data...');
  await Promise.all([
    User.deleteMany({}), Department.deleteMany({}), Category.deleteMany({}),
    Complaint.deleteMany({}), Notification.deleteMany({}), Counter.deleteMany({}),
  ]);

  // Departments and categories
  const depts = {};
  for (const d of DEPARTMENTS) {
    depts[d.key] = await Department.create({ name: d.name, email: d.email, personInCharge: d.pic, personInChargeEmail: d.picEmail });
  }
  const cats = {};
  for (const c of CATEGORIES) {
    cats[c.key] = await Category.create({
      name: c.name, description: c.description, defaultDepartment: depts[c.dept]._id, isActive: c.isActive !== false,
    });
  }

  // Users (created one by one so the password hook runs)
  const admin = await User.create({ name: 'Admin Office', email: 'admin@uptm.edu.my', password: PASSWORDS.admin, role: ROLES.ADMIN });
  const deptUsers = {};
  const deptNames = { F: 'Facilities Office', I: 'IT Centre Helpdesk', A: 'Academic Affairs Unit', H: 'Student Affairs Unit', N: 'Finance Office' };
  for (const d of DEPARTMENTS) {
    deptUsers[d.key] = await User.create({
      name: deptNames[d.key], email: d.email, password: PASSWORDS.department, role: ROLES.DEPARTMENT, department: depts[d.key]._id,
    });
  }
  const people = [];
  for (const p of COMPLAINANTS) {
    people.push(await User.create({ ...p, password: p.role === ROLES.STUDENT ? PASSWORDS.student : PASSWORDS.staff }));
  }
  const activePeople = people.filter((p) => p.isActive);

  // Complaints
  const specs = RAW.map((r, i) => ({
    date: at(2026, 5 + Number(r[0]), ((i * 7) % 26) + 1, 8 + (i % 8)),
    cat: r[1], code: r[3], days: r.length > 4 ? Number(r.slice(4)) : 0, titleIdx: i,
  }));
  OCTOBER.forEach(([day, cat, code, d, t], i) => {
    specs.push({ date: at(2026, 9, day, 9 + (i % 6)), cat, code, days: d, titleIdx: t, october: true });
  });
  specs.sort((a, b) => a.date - b.date);

  const docs = [];
  specs.forEach((s, i) => {
    const pool = TITLES[s.cat];
    const title = pool[s.titleIdx % pool.length];
    const complainant = activePeople[i % activePeople.length];
    const dept = depts[s.cat];
    const handler = deptUsers[s.cat];
    const created = s.date;
    const assignedAt = addDays(created, 0.1);
    const timeline = [{ status: STATUS.SUBMITTED, remark: 'Complaint submitted', by: complainant._id, at: created }];
    const doc = {
      complaintNo: `UC-2026-${String(i + 1).padStart(4, '0')}`,
      title,
      description: `${title}. Reported through UPTMCares. Please look into this as soon as possible.`,
      location: ['Block A', 'Block B', 'Block C', 'Library', 'Hostel'][i % 5],
      category: cats[s.cat]._id,
      complainant: complainant._id,
      status: STATUS.SUBMITTED,
      evidence: [],
      responses: [],
      timeline,
      createdAt: created,
      updatedAt: created,
    };

    if (s.code === 'X') {
      doc.status = STATUS.REJECTED;
      doc.rejection = { reason: 'Duplicate complaint', note: 'This issue was already reported and is being handled.', by: admin._id, at: addDays(created, 0.2) };
      doc.closedAt = addDays(created, 0.2);
      timeline.push({ status: STATUS.REJECTED, remark: 'Duplicate complaint', by: admin._id, at: doc.closedAt });
    }
    if (['A', 'P', 'R'].includes(s.code)) {
      doc.department = dept._id;
      doc.assignedAt = assignedAt;
      doc.status = STATUS.ASSIGNED;
      timeline.push({ status: STATUS.ASSIGNED, remark: `Assigned to ${dept.name}`, by: admin._id, at: assignedAt });
    }
    if (['P', 'R'].includes(s.code)) {
      const started = addDays(created, 0.4);
      doc.status = STATUS.IN_PROGRESS;
      timeline.push({ status: STATUS.IN_PROGRESS, remark: 'Work has started', by: handler._id, at: started });
      doc.responses.push({ message: 'We have received your complaint and a technician has been scheduled.', by: handler._id, at: started });
    }
    if (s.code === 'R') {
      doc.resolvedAt = addDays(created, s.days);
      doc.status = STATUS.RESOLVED;
      timeline.push({ status: STATUS.RESOLVED, remark: 'Issue fixed and checked', by: handler._id, at: doc.resolvedAt });
      if (!s.october) {
        doc.status = STATUS.CLOSED;
        doc.closedAt = addDays(doc.resolvedAt, 1);
        const rating = 3 + (i % 3);
        doc.feedback = { rating, comment: rating >= 4 ? 'Thank you, settled quickly.' : 'Fixed, but took a while.', at: doc.closedAt };
        timeline.push({ status: STATUS.CLOSED, remark: `Closed with a rating of ${rating}/5`, by: complainant._id, at: doc.closedAt });
      }
    }
    doc.updatedAt = timeline[timeline.length - 1].at;
    docs.push(new Complaint(doc).toObject());
  });

  // Raw insert keeps the back-dated createdAt values
  await Complaint.collection.insertMany(docs);
  await Counter.create({ _id: 'complaint-2026', seq: docs.length });

  // A few notifications so the bell icon has something to show
  const latest = await Complaint.find().sort({ createdAt: -1 }).limit(3);
  await Notification.insertMany([
    ...latest.map((c) => ({ user: admin._id, type: 'new_complaint', title: 'New complaint submitted', message: `${c.complaintNo}: ${c.title}`, complaint: c._id })),
    { user: people[0]._id, type: 'assigned', title: 'Your complaint has been assigned', message: `${latest[0].complaintNo} is now being handled`, complaint: latest[0]._id },
  ]);

  console.log(`\nSeeded ${DEPARTMENTS.length} departments, ${CATEGORIES.length} categories, ${1 + DEPARTMENTS.length + COMPLAINANTS.length} users, ${docs.length} complaints.\n`);
  console.log('Sign-in accounts:');
  console.log(`  Admin       admin@uptm.edu.my              ${PASSWORDS.admin}`);
  console.log(`  Department  facilities@uptm.edu.my         ${PASSWORDS.department}   (also itcentre@, academic@, studentaffairs@, finance@)`);
  console.log(`  Student     nuraisyah@student.uptm.edu.my  ${PASSWORDS.student}`);
  console.log(`  Staff       farah@uptm.edu.my              ${PASSWORDS.staff}\n`);
}

seed()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
