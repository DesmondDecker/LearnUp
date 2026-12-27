import express, { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Application, CalendarEvent, Product, School } from "./models";
import { rawFile, send, store } from "./files";
import { skip } from "./http";
import { HttpError, auth, platformAdmin, schoolRole } from "./http";

export const directory = Router();
const id = z.string().regex(/^[a-f\d]{24}$/i);
const opt = z.string().trim().max(2000).optional();

directory.get("/public/schools", async (req, res) => {
  const d = z
    .object({
      q: z.string().max(80).optional(),
      level: z.string().optional(),
      page: z.coerce.number().int().min(1).default(1),
      lat: z.coerce.number().min(-90).max(90).optional(),
      lng: z.coerce.number().min(-180).max(180).optional(),
    })
    .parse(req.query);
  const filter: Record<string, unknown> = { status: "verified" };
  if (d.q) {
    const r = new RegExp(d.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: r }, { town: r }, { district: r }];
  }
  if (d.level) filter.levels = d.level;
  const near = d.lat !== undefined && d.lng !== undefined;
  if (near) filter.location = { $near: { $geometry: { type: "Point", coordinates: [d.lng, d.lat] } } };
  const query = School.find(filter)
    .select("name town district levels logo")
    .skip((d.page - 1) * 20)
    .limit(20);
  res.json(await (near ? query : query.sort({ name: 1 })));
});

directory.get("/public/schools/:id", async (req, res) => {
  const school = await School.findOne({ _id: id.parse(String(req.params.id)), status: "verified" });
  if (!school) throw new HttpError(404, "School not found");
  res.json(school);
});

directory.patch("/schools/:schoolId/profile", auth, schoolRole("school_admin"), async (req, res) => {
  const d = z
    .object({
      ageRules: z
        .string()
        .max(4000)
        .transform((v) =>
          v
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean)
            .slice(0, 20),
        )
        .optional(),
      sections: z
        .string()
        .max(4000)
        .transform((v) =>
          v
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean)
            .slice(0, 20),
        )
        .optional(),
      headline: opt,
      classesOffered: z
        .string()
        .max(1000)
        .transform((v) =>
          v
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean)
            .slice(0, 15),
        )
        .optional(),
      questions: z
        .string()
        .max(1000)
        .transform((v) =>
          v
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean)
            .slice(0, 15),
        )
        .optional(),
      applicationFee: z.coerce
        .number()
        .min(0)
        .max(1e7)
        .transform((v) => Math.round(v * 100))
        .optional(),
      minDocuments: z.coerce.number().int().min(0).max(6).optional(),
      studentAccounts: z.enum(["true", "false"]).optional(),
      about: opt,
      address: opt,
      phone: opt,
      facilities: opt,
      admissionRequirements: opt,
      website: z
        .string()
        .url()
        .regex(/^https?:/)
        .or(z.literal(""))
        .optional(),
      admissionDeadline: z.string().date().or(z.literal("")).optional(),
      lat: z.coerce.number().min(-90).max(90).optional(),
      lng: z.coerce.number().min(-180).max(180).optional(),
    })
    .parse(req.body);
  const { lat, lng, admissionDeadline, headline, sections, ...rest } = d;
  if (d.ageRules?.some((r) => !/^.+:\s*\d+\s*-\s*\d+$/.test(r)))
    throw new HttpError(400, "Write each age rule like Class 1: 5-8");
  res.json(
    await School.findByIdAndUpdate(
      String(req.params.schoolId),
      {
        ...rest,
        ...(headline !== undefined && { "site.headline": headline }),
        ...(sections && { "site.sections": sections }),
        ...(admissionDeadline && { admissionDeadline }),
        ...(lat !== undefined && lng !== undefined && { location: { type: "Point", coordinates: [lng, lat] } }),
      },
      { returnDocument: "after" },
    ),
  );
});

directory.post("/applications", auth, async (req, res) => {
  const need = z.string().trim().min(1).max(120);
  const d = z
    .object({
      schoolId: id,
      type: z.enum(["enrolled", "admission", "early_years"]),
      childName: need,
      dateOfBirth: z.string().date(),
      gender: z.enum(["female", "male"]),
      classSought: need,
      relationship: need,
      admissionNumber: opt,
      emergencyContact: opt,
      careNotes: opt,
      answers: z.array(z.string().trim().min(1).max(500)).max(15).default([]),
    })
    .refine((v) => v.type !== "early_years" || !!v.emergencyContact, {
      path: ["emergencyContact"],
      message: "Required",
    })
    .refine((v) => new Date(v.dateOfBirth) < new Date(), { path: ["dateOfBirth"], message: "Must be in the past" })
    .parse(req.body);
  const school = await School.findOne({ _id: d.schoolId, status: "verified" });
  if (!school) throw new HttpError(404, "School not found");
  let answers: { question: string; answer: string }[] = [];
  if (d.type !== "enrolled") {
    if (
      school.admissionDeadline &&
      school.admissionDeadline.toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10)
    )
      throw new HttpError(400, "Applications have closed");
    if (school.classesOffered.length && !school.classesOffered.includes(d.classSought))
      throw new HttpError(400, "That class is not open for applications");
    if (d.answers.length !== school.questions.length) throw new HttpError(400, "Answer all the school’s questions");
    const rule = school.ageRules
      .map((r) => r.match(/^(.+):\s*(\d+)\s*-\s*(\d+)$/)!)
      .find((r) => r[1].trim().toLowerCase() === d.classSought.toLowerCase());
    const age = Math.floor((Date.now() - Date.parse(d.dateOfBirth)) / 31557600000);
    if (rule && (age < +rule[2] || age > +rule[3]))
      throw new HttpError(400, `${d.classSought} is for ages ${rule[2]} to ${rule[3]}`);
    answers = school.questions.map((question, i) => ({ question, answer: d.answers[i] }));
  }
  res.status(201).json(await Application.create({ ...d, answers, parentId: res.locals.userId }));
});

directory.get("/applications/mine", auth, async (_req, res) => {
  res.json(
    await Application.find({ parentId: res.locals.userId }).populate("schoolId", "name").sort({ createdAt: -1 }),
  );
});

directory.get("/schools/:schoolId/applications", auth, schoolRole("school_admin", "admissions"), async (req, res) => {
  res.json(
    await Application.find({ schoolId: String(req.params.schoolId) })
      .populate("parentId", "name phone")
      .sort({ createdAt: -1 })
      .skip(skip(req))
      .limit(50),
  );
});

directory.post(
  "/schools/:schoolId/photos",
  auth,
  schoolRole("school_admin"),
  express.raw({ type: "image/jpeg", limit: "2mb" }),
  async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.toString("hex", 0, 3) !== "ffd8ff")
      throw new HttpError(400, "Upload a JPEG photo up to 2 MB");
    const { fileId } = await store(req, "photos", ["image/jpeg"]);
    const s = await School.updateOne(
      { _id: String(req.params.schoolId), "photos.5": { $exists: false } },
      { $push: { photos: fileId } },
    );
    if (!s.modifiedCount) {
      throw new HttpError(400, "Limit of 6 photos reached");
    }
    res.status(201).json({ id: fileId });
  },
);
directory.get("/public/photos/:pid", async (req, res) => {
  const _id = new mongoose.Types.ObjectId(id.parse(String(req.params.pid)));
  if (
    !(await School.exists({ $or: [{ photos: _id }, { logo: _id }], status: "verified" })) &&
    !(await Product.exists({ image: _id }))
  )
    throw new HttpError(404, "Photo not found");
  res.set({
    "Content-Type": "image/jpeg",
    "Cache-Control": "public, max-age=86400",
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  await send(res, "photos", _id, "image/jpeg");
});

directory.put("/schools/:schoolId/logo", auth, schoolRole("school_admin"), rawFile, async (req, res) => {
  const { fileId } = await store(req, "photos", ["image/jpeg"]);
  await School.updateOne({ _id: String(req.params.schoolId) }, { logo: fileId });
  res.status(204).end();
});
directory.put("/platform/products/:pid/image", auth, platformAdmin, rawFile, async (req, res) => {
  const pid = id.parse(String(req.params.pid));
  if (!(await Product.exists({ _id: pid }))) throw new HttpError(404, "Item not found");
  const { fileId } = await store(req, "photos", ["image/jpeg"]);
  await Product.updateOne({ _id: pid }, { image: fileId });
  res.status(204).end();
});

directory.get("/public/site/:id", async (req, res) => {
  const school = await School.findOne({ _id: id.parse(String(req.params.id)), status: "verified" })
    .select("name town district about address phone logo photos site")
    .lean();
  if (!school) throw new HttpError(404, "School not found");
  const events = await CalendarEvent.find({
    schoolId: school._id,
    start: { $gte: new Date().toISOString().slice(0, 10) },
    type: { $ne: "meeting" },
  })
    .select("title start")
    .sort({ start: 1 })
    .limit(10)
    .lean();
  res.json({ ...school, events });
});
