import { createHmac } from "crypto";
import { Schema, model } from "mongoose";

export const ROLES = ["school_admin", "management", "admissions", "finance", "teacher", "transport"] as const;
export type Role = (typeof ROLES)[number];
const ref = (r: string) => ({ type: Schema.Types.ObjectId, ref: r, required: true });
const str = { type: String, required: true, trim: true };

export const User = model(
  "User",
  new Schema(
    {
      name: str,
      phone: { type: String, trim: true, unique: true, sparse: true },
      learnupId: { type: String, unique: true, sparse: true },
      studentId: { type: Schema.Types.ObjectId, ref: "Student" },
      passwordHash: { ...str, select: false },
      platformAdmin: { type: Boolean, default: false },
      disabled: { type: Boolean, default: false },
      mutedPush: [String],
      totp: { type: String, select: false },
      totpOn: Boolean,
      totpStep: { type: Number, select: false },
      termsAcceptedAt: Date,
      termsVersion: String,
      resetHash: { type: String, select: false },
      resetExpires: { type: Date, select: false },
    },
    { timestamps: true },
  ),
);

export const School = model(
  "School",
  new Schema(
    {
      name: str,
      district: str,
      town: str,
      levels: [{ type: String, enum: ["nursery", "preschool", "kindergarten", "primary", "jss", "sss"] }],
      status: { type: String, enum: ["pending", "verified", "suspended"], default: "pending" },
      grading: [{ _id: false, min: Number, grade: String }],
      logo: Schema.Types.ObjectId,
      photos: [Schema.Types.ObjectId],
      studentLimit: Number,
      applicationFee: { type: Number, default: 0 },
      terms: [{ year: String, name: String, start: String, end: String }],
      ageRules: [String],
      site: { headline: String, sections: [String] },
      classesOffered: [String],
      questions: [String],
      minDocuments: { type: Number, default: 0 },
      studentAccounts: { type: Boolean, default: false },
      supportUntil: Date,
      plan: String,
      paidUntil: String,
      about: String,
      address: String,
      phone: String,
      website: String,
      facilities: String,
      admissionRequirements: String,
      admissionDeadline: Date,
      location: {
        type: new Schema(
          { type: { type: String, enum: ["Point"], required: true }, coordinates: { type: [Number], required: true } },
          { _id: false },
        ),
      },
    },
    { timestamps: true },
  ).index({ location: "2dsphere" }),
);

const application = new Schema(
  {
    parentId: ref("User"),
    schoolId: ref("School"),
    type: { type: String, enum: ["enrolled", "admission", "early_years"], required: true },
    childName: str,
    dateOfBirth: str,
    gender: str,
    classSought: str,
    relationship: str,
    admissionNumber: String,
    emergencyContact: String,
    careNotes: String,
    status: { type: String, enum: ["submitted", "info_requested", "approved", "rejected"], default: "submitted" },
    answers: [{ _id: false, question: String, answer: String }],
    feeReference: String,
    schoolNote: String,
    parentReply: String,
    studentId: { type: Schema.Types.ObjectId, ref: "Student" },
    documents: [{ fileId: Schema.Types.ObjectId, name: String, mime: String }],
  },
  { timestamps: true },
);
application.index({ parentId: 1, schoolId: 1, childName: 1, dateOfBirth: 1 }, { unique: true });
export const Application = model("Application", application);

const membership = new Schema(
  {
    userId: ref("User"),
    schoolId: ref("School"),
    whatsapp: String,
    role: { type: String, enum: ROLES, required: true },
  },
  { timestamps: true },
);
membership.index({ schoolId: 1, userId: 1 }, { unique: true });
export const Membership = model("SchoolMembership", membership);

export const Session = model(
  "RefreshSession",
  new Schema({
    userId: ref("User"),
    family: str,
    tokenHash: { ...str, unique: true },
    used: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true, expires: 0 },
  }),
);

export const Audit = auditModel(
  "AuditLog",
  new Schema(
    {
      actorId: ref("User"),
      schoolId: { type: Schema.Types.ObjectId },
      action: str,
      targetId: str,
    },
    { timestamps: true },
  ),
);

export const Student = model(
  "Student",
  new Schema(
    {
      learnupId: { ...str, unique: true },
      fullName: str,
      dateOfBirth: str,
      gender: str,
      claimHash: { type: String, select: false },
      claimExpires: { type: Date, select: false },
      verifyToken: { type: String, unique: true, sparse: true },
      activationHash: { type: String, select: false },
      activationExpires: { type: Date, select: false },
    },
    { timestamps: true },
  ),
);

const enrolment = new Schema(
  {
    studentId: ref("Student"),
    schoolId: ref("School"),
    className: str,
    admissionNumber: String,
    active: { type: Boolean, default: true },
    graduated: Boolean,
    classId: { type: Schema.Types.ObjectId, ref: "Class" },
  },
  { timestamps: true },
);
enrolment.index({ studentId: 1 }, { unique: true, partialFilterExpression: { active: true } });
enrolment.index(
  { schoolId: 1, admissionNumber: 1 },
  { unique: true, partialFilterExpression: { admissionNumber: { $type: "string" } } },
);
export const Enrolment = model("Enrolment", enrolment);

const link = new Schema({ parentId: ref("User"), studentId: ref("Student"), relationship: str }, { timestamps: true });
link.index({ parentId: 1, studentId: 1 }, { unique: true });
export const ParentLink = model("ParentStudentRelationship", link);

const oid = { type: Schema.Types.ObjectId };
const classroom = new Schema({
  schoolId: ref("School"),
  year: str,
  name: str,
  teacherId: { ...oid, ref: "User" },
  stream: String,
  subjects: [{ _id: false, name: String, teacherId: oid }],
  timetable: [{ day: String, start: String, subject: String }],
  exams: [{ subject: String, date: String, start: String, venue: String }],
});
classroom.index({ schoolId: 1, year: 1, name: 1 }, { unique: true });
export const Classroom = model("Class", classroom);

const attendance = new Schema({
  schoolId: ref("School"),
  classId: ref("Class"),
  studentId: ref("Student"),
  date: str,
  status: { type: String, enum: ["present", "absent", "late", "excused", "early_departure"], required: true },
});
attendance.index({ studentId: 1, date: 1, schoolId: 1 }, { unique: true });
export const Attendance = model("Attendance", attendance);

export const Assessment = model(
  "Assessment",
  new Schema(
    {
      schoolId: ref("School"),
      classId: ref("Class"),
      subject: str,
      term: str,
      title: str,
      maxScore: { type: Number, required: true },
      published: { type: Boolean, default: false },
      scores: [{ _id: false, studentId: oid, score: Number }],
    },
    { timestamps: true },
  ),
);

const transfer = new Schema(
  {
    studentId: ref("Student"),
    parentId: ref("User"),
    fromSchoolId: ref("School"),
    toSchoolId: ref("School"),
    classSought: str,
    status: {
      type: String,
      enum: ["requested", "released", "declined", "accepted", "rejected", "cancelled"],
      default: "requested",
    },
    open: { type: Boolean, default: true },
    note: String,
    records: Schema.Types.Mixed,
  },
  { timestamps: true },
);
transfer.index({ studentId: 1 }, { unique: true, partialFilterExpression: { open: true } });
export const Transfer = model("StudentTransfer", transfer);

// Money is stored as whole cents to avoid rounding errors.
const invoice = new Schema(
  {
    schoolId: ref("School"),
    studentId: ref("Student"),
    title: str,
    dueDate: str,
    amount: { type: Number, required: true },
    discount: { type: Number, default: 0 },
    discountReason: String,
    paid: { type: Number, default: 0 },
  },
  { timestamps: true },
);
invoice.index({ schoolId: 1, studentId: 1, title: 1, dueDate: 1 }, { unique: true });
export const Invoice = model("Invoice", invoice);

const payment = new Schema(
  {
    schoolId: ref("School"),
    invoiceId: ref("Invoice"),
    amount: { type: Number, required: true },
    method: str,
    reference: String,
    key: str,
    receipt: str,
    reversedReason: String,
  },
  { timestamps: true },
);
payment.index({ schoolId: 1, key: 1 }, { unique: true });
payment.index(
  { schoolId: 1, method: 1, reference: 1 },
  { unique: true, partialFilterExpression: { reference: { $type: "string" } } },
);
export const Payment = model("Payment", payment);

const notification = new Schema(
  { userId: ref("User"), push: String, key: str, title: str, body: str, read: { type: Boolean, default: false } },
  { timestamps: true },
);
notification.index({ userId: 1, key: 1 }, { unique: true });
export const Notification = model("Notification", notification);

export const RequirementList = model(
  "SchoolRequirementList",
  new Schema(
    {
      schoolId: ref("School"),
      classId: ref("Class"),
      term: str,
      status: { type: String, enum: ["draft", "published", "archived"], default: "draft" },
      items: [
        { name: String, quantity: Number, price: Number, note: String, productId: { type: Schema.Types.ObjectId } },
      ],
    },
    { timestamps: true },
  ),
);

const checklist = new Schema({
  userId: ref("User"),
  studentId: ref("Student"),
  listId: ref("SchoolRequirementList"),
  done: [Schema.Types.ObjectId],
});
checklist.index({ userId: 1, studentId: 1, listId: 1 }, { unique: true });
export const Checklist = model("ParentPreparationChecklist", checklist);

export const Product = model(
  "Product",
  new Schema(
    {
      name: str,
      category: str,
      image: Schema.Types.ObjectId,
      price: { type: Number, required: true },
      stock: { type: Number, required: true, min: 0 },
      supplier: { type: String, select: false },
      commissionPct: { type: Number, select: false },
    },
    { timestamps: true },
  ),
);

export const Order = model(
  "Order",
  new Schema(
    {
      userId: ref("User"),
      studentId: ref("Student"),
      total: { type: Number, required: true },
      fulfilment: str,
      address: String,
      status: {
        type: String,
        enum: ["placed", "ready", "completed", "cancelled", "return_requested", "returned"],
        default: "placed",
      },
      items: [{ _id: false, productId: Schema.Types.ObjectId, name: String, price: Number, quantity: Number }],
    },
    { timestamps: true },
  ),
);

export const CalendarEvent = model(
  "CalendarEvent",
  new Schema({ schoolId: ref("School"), title: str, type: str, start: str, details: String }),
);
export const Route = model(
  "TransportRoute",
  new Schema({
    schoolId: ref("School"),
    providerId: ref("User"),
    name: str,
    pickup: str,
    dropoff: str,
    time: str,
    seats: { type: Number, required: true },
    taken: { type: Number, default: 0 },
    price: { type: Number, required: true },
  }),
);
const subscription = new Schema({
  schoolId: ref("School"),
  routeId: ref("TransportRoute"),
  studentId: ref("Student"),
  parentId: ref("User"),
  status: { type: String, enum: ["applied", "active", "declined", "ended"], default: "applied" },
  open: { type: Boolean, default: true },
  payments: [{ month: String, amount: Number, reversed: String }],
  boarding: [{ _id: false, date: String, event: String }],
});
subscription.index({ studentId: 1, routeId: 1 }, { unique: true, partialFilterExpression: { open: true } });
export const Subscription = model("TransportSubscription", subscription);

export const Ticket = model(
  "SupportRequest",
  new Schema(
    {
      userId: ref("User"),
      subject: str,
      message: str,
      reply: String,
      status: { type: String, enum: ["open", "closed"], default: "open" },
    },
    { timestamps: true },
  ),
);

const remark = new Schema(
  { schoolId: ref("School"), studentId: ref("Student"), term: str, text: str },
  { timestamps: true },
);
remark.index({ schoolId: 1, studentId: 1, term: 1 }, { unique: true });
export const Remark = model("ReportRemark", remark);
export async function assertRoom(schoolId: any) {
  const s = await School.findById(schoolId);
  if (s?.studentLimit && (await Enrolment.countDocuments({ schoolId, active: true })) >= s.studentLimit) return false;
  return true;
}

export const PushSub = model(
  "PushSubscription",
  new Schema({ userId: ref("User"), endpoint: { ...str, unique: true }, keys: { p256dh: String, auth: String } }),
);

export const PriorRecord = model(
  "PriorRecord",
  new Schema(
    {
      studentId: ref("Student"),
      parentId: ref("User"),
      previousSchool: str,
      year: str,
      fileId: ref("File"),
      mime: str,
    },
    { timestamps: true },
  ),
);
export const Bill = model(
  "SchoolBill",
  new Schema(
    { schoolId: ref("School"), amount: { type: Number, required: true }, coversUntil: str, reference: String },
    { timestamps: true },
  ),
);

const device = new Schema({
  userId: ref("User"),
  deviceId: str,
  tokenHash: str,
  checkedAt: { type: Date, required: true },
});
device.index({ userId: 1, deviceId: 1 }, { unique: true });
export const Device = model("Device", device);

export const Hit = model("RateHit", new Schema({ _id: String, n: Number, expiresAt: { type: Date, expires: 0 } }));
export const Lock = model("JobLock", new Schema({ _id: String, expiresAt: { type: Date, expires: 0 } }));
export const Template = model(
  "NotificationTemplate",
  new Schema({ title: { ...str, unique: true }, heading: str, body: str }),
);

// Each audit entry is signed and also written to the server log, so a copy lives outside the database.
function auditModel(name: string, schema: Schema) {
  schema.add({ sig: String });
  schema.pre("save", function () {
    this.set(
      "sig",
      createHmac("sha256", process.env.AUDIT_KEY ?? process.env.JWT_SECRET!)
        .update(JSON.stringify([this.get("actorId"), this.get("schoolId"), this.get("action"), this.get("targetId")]))
        .digest("hex"),
    );
  });
  schema.post("save", (doc: any) => void console.log("AUDIT", JSON.stringify(doc.toObject())));
  return model(name, schema);
}
const invitation = new Schema({
  schoolId: ref("School"),
  userId: ref("User"),
  role: { type: String, enum: ROLES, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});
invitation.index({ schoolId: 1, userId: 1 }, { unique: true });
export const Invitation = model("Invitation", invitation);
export const Otp = model(
  "Otp",
  new Schema({ _id: String, hash: String, tries: Number, expiresAt: { type: Date, expires: 0 } }),
);

// Summit's permission to register one school, tied to the administrator's phone number.
export const SchoolCode = model(
  "SchoolCode",
  new Schema({ _id: String, hash: String, expiresAt: { type: Date, expires: 0 } }),
);
