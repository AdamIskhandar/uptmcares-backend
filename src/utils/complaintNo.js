import Counter from '../models/Counter.js';

// Produces readable, sequential numbers per year: UC-2026-0001, UC-2026-0002 ...
async function generateComplaintNo(date = new Date()) {
  const year = date.getFullYear();
  const counter = await Counter.findOneAndUpdate(
    { _id: `complaint-${year}` },
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true }
  );
  return `UC-${year}-${String(counter.seq).padStart(4, '0')}`;
}

export default generateComplaintNo;
