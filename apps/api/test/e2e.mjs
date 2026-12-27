import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { spawn, execSync } from "node:child_process";
import https from "node:https";
import { createECDH, createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import webpush from "web-push";
execSync(
  "openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -keyout /tmp/lu-key.pem -out /tmp/lu-cert.pem",
  { stdio: "ignore" },
);
const pushes = [];
const pushService = https
  .createServer({ key: readFileSync("/tmp/lu-key.pem"), cert: readFileSync("/tmp/lu-cert.pem") }, (req, res) => {
    pushes.push(req.headers);
    res.writeHead(pushes.length === 1 ? 503 : 201).end();
  })
  .listen(4998);
const vapid = webpush.generateVAPIDKeys();

const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const uri = db.getUri("test");
const api = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_TLS_REJECT_UNAUTHORIZED: "0",
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:t@example.com",
    MONGODB_URI: uri,
    JWT_SECRET: "test-secret-test-secret-test-secret",
    WEB_ORIGIN: "http://localhost:5173",
    PORT: "4999",
  },
});
try {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch("http://localhost:4999");
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  await mongoose.connect(uri);
  const rawCall = async (path, method = "GET", { token, body, cookie } = {}) => {
    const r = await fetch("http://localhost:4999/api/v1" + path, {
      method,
      body: body && JSON.stringify(body),
      headers: {
        "Content-Type": "application/json",
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(cookie && { Cookie: cookie }),
      },
    });
    return { s: r.status, d: await r.json().catch(() => null), c: r.headers.get("set-cookie")?.split(";")[0] };
  };
  // registers tokens by phone so that staff invitations can be accepted straight away
  const tokens = new Map();
  const call = async (path, method, opts) => {
    // ordinary users need a Summit code to register a school; issue one directly for the tests
    if (path === "/schools" && method === "POST" && opts.body?.name) {
      const me = (await rawCall("/auth/me", "GET", { token: opts.token })).d;
      await mongoose.connection
        .collection("schoolcodes")
        .insertOne({
          _id: me.phone,
          hash: createHash("sha256").update("cafe").digest("hex"),
          expiresAt: new Date(Date.now() + 60000),
        });
      assert.equal((await rawCall(path, method, { ...opts, body: opts.body })).s, 403);
      opts = { ...opts, body: { ...opts.body, code: "cafe" } };
    }
    const r = await rawCall(path, method, opts);
    if (path === "/auth/register" && r.s === 201) tokens.set(opts.body.phone.slice(-8), r.d.accessToken);
    if (path.endsWith("/members") && method === "POST" && r.s === 201)
      assert.equal(
        (
          await rawCall(`/schools/invitations/${r.d._id}/accept`, "POST", {
            token: tokens.get(opts.body.phone.slice(-8)),
          })
        ).s,
        204,
      );
    return r;
  };
  const reg = (phone) =>
    call("/auth/register", "POST", { body: { name: "Test User", phone, password: "password123", acceptTerms: true } });
  const a = await reg("076000001"),
    b = await reg("076000002");
  assert.equal(a.s, 201);
  assert.equal((await reg("+23276000001")).s, 409);
  const s = await call("/schools", "POST", {
    token: a.d.accessToken,
    body: { name: "Test School", town: "Bo", district: "Bo", levels: ["primary"] },
  });
  assert.equal(s.s, 201);
  assert.equal((await call("/schools/mine", "GET", { token: a.d.accessToken })).d.length, 1);
  const members = `/schools/${s.d._id}/members`;
  assert.equal((await call(members, "GET", { token: b.d.accessToken })).s, 403);
  assert.equal((await call(`/schools/${s.d._id}/verify`, "PATCH", { token: a.d.accessToken })).s, 403);
  assert.equal(
    (await call(members, "POST", { token: a.d.accessToken, body: { phone: "076000002", role: "teacher" } })).s,
    201,
  );
  assert.equal((await call(members, "GET", { token: b.d.accessToken })).s, 403);
  const r1 = await call("/auth/refresh", "POST", { cookie: a.c });
  assert.equal(r1.s, 200);
  assert.equal((await call("/auth/refresh", "POST", { cookie: a.c })).s, 401);
  assert.equal((await call("/auth/refresh", "POST", { cookie: r1.c })).s, 401);
  const admin = await reg("076000003");
  await mongoose.connection.collection("users").updateOne({ phone: "+23276000003" }, { $set: { platformAdmin: true } });
  assert.equal((await call(`/public/schools/${s.d._id}`)).s, 404);
  assert.equal((await call(`/schools/${s.d._id}/verify`, "PATCH", { token: admin.d.accessToken })).s, 200);
  assert.equal(
    (await call(`/schools/${s.d._id}/profile`, "PATCH", { token: a.d.accessToken, body: { lat: 7.96, lng: -11.74 } }))
      .s,
    200,
  );
  assert.equal((await call("/public/schools?lat=8&lng=-11.7&q=Test")).d.length, 1);
  const child = {
    schoolId: s.d._id,
    type: "admission",
    childName: "Test Child",
    dateOfBirth: "2019-01-01",
    gender: "female",
    classSought: "Class 1",
    relationship: "Mother",
  };
  assert.equal((await call("/applications", "POST", { token: b.d.accessToken, body: child })).s, 201);
  assert.equal((await call("/applications", "POST", { token: b.d.accessToken, body: child })).s, 409);
  assert.equal((await call(`/schools/${s.d._id}/applications`, "GET", { token: b.d.accessToken })).s, 403);
  assert.equal((await call(`/schools/${s.d._id}/applications`, "GET", { token: a.d.accessToken })).d.length, 1);
  const app = await fetch("http://localhost:4999/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Client": "app" },
    body: JSON.stringify({ phone: "076000002", password: "password123" }),
  }).then((r) => r.json());
  const again = await fetch("http://localhost:4999/api/v1/auth/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Client": "app" },
    body: JSON.stringify({ refresh: app.refreshToken }),
  });
  assert.equal(again.status, 200);
  const list = `/schools/${s.d._id}/applications`;
  const appId = (await call(list, "GET", { token: a.d.accessToken })).d[0]._id;
  const up = (body, token) =>
    fetch(`http://localhost:4999/api/v1/applications/${appId}/documents?name=b.pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/pdf", Authorization: `Bearer ${token}` },
      body,
    });
  assert.equal((await up("not a pdf", b.d.accessToken)).status, 400);
  const ok = await up("%PDF-1.4 test", b.d.accessToken);
  assert.equal(ok.status, 201);
  const file = `http://localhost:4999/api/v1/applications/${appId}/documents/${(await ok.json()).documents[0].fileId}`;
  const get = (token) => fetch(file, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(await (await get(a.d.accessToken)).text(), "%PDF-1.4 test");
  const stranger = await reg("076000004");
  assert.equal((await get(stranger.d.accessToken)).status, 404);
  const decide = (body) => call(`${list}/${appId}/decision`, "POST", { token: a.d.accessToken, body });
  assert.equal((await decide({ decision: "rejected" })).s, 400);
  assert.equal((await decide({ decision: "approved" })).s, 200);
  assert.equal((await decide({ decision: "approved" })).s, 404);
  const kids = (await call("/me/children", "GET", { token: b.d.accessToken })).d;
  assert.match(kids[0].student.learnupId, /^LU-/);
  assert.equal((await call("/me/children", "GET", { token: stranger.d.accessToken })).d.length, 0);
  const S = `/schools/${s.d._id}`,
    A = { token: a.d.accessToken },
    teacher = await reg("076000005");
  await call(members, "POST", { ...A, body: { phone: "076000005", role: "teacher" } });
  const T = { token: teacher.d.accessToken };
  const teacherId = (await call("/auth/me", "GET", T)).d._id,
    studentId = kids[0].student._id;
  const c = (await call(`${S}/classes`, "POST", { ...A, body: { name: "Class 1", year: "2026/2027" } })).d;
  const C = `${S}/classes/${c._id}`,
    mark = { date: "2026-01-10", marks: [{ studentId, status: "late" }] };
  assert.equal((await call(C, "GET", T)).s, 403);
  assert.equal((await call(`${C}/setup`, "POST", { ...A, body: { studentId } })).s, 200);
  assert.equal((await call(`${C}/setup`, "POST", { ...A, body: { teacherId, subject: "Maths" } })).s, 200);
  assert.equal((await call(`${C}/attendance`, "PUT", { ...T, body: mark })).s, 204);
  const work = { subject: "Maths", term: "1", title: "Test", maxScore: 20, scores: [{ studentId, score: 16 }] };
  assert.equal((await call(`${C}/assessments`, "POST", { ...T, body: { ...work, subject: "English" } })).s, 403);
  const made = await call(`${C}/assessments`, "POST", { ...T, body: work });
  assert.equal(made.s, 201);
  const rec = () => call(`/me/children/${studentId}/record`, "GET", { token: b.d.accessToken });
  assert.equal((await rec()).d.results.length, 0);
  await call(`${S}/grading`, "PUT", {
    ...A,
    body: {
      bands: [
        { grade: "F", min: 0 },
        { grade: "A", min: 75 },
      ],
    },
  });
  assert.equal((await call(`${S}/assessments/${made.d._id}/publish`, "POST", T)).s, 403);
  assert.equal((await call(`${S}/assessments/${made.d._id}/publish`, "POST", A)).s, 204);
  const out = (await rec()).d;
  assert.equal(out.results[0].grade, "A");
  assert.equal(out.attendance[0].status, "late");
  const dest = await reg("076000006"),
    D = { token: dest.d.accessToken },
    P = { token: b.d.accessToken };
  const s2 = (
    await call("/schools", "POST", {
      ...D,
      body: { name: "New School", town: "Kenema", district: "Kenema", levels: ["primary"] },
    })
  ).d;
  await call(`/schools/${s2._id}/verify`, "PATCH", { token: admin.d.accessToken });
  const made2 = await call("/transfers", "POST", {
    ...P,
    body: { studentId, toSchoolId: s2._id, classSought: "Class 2" },
  });
  assert.equal(made2.s, 201);
  const tid = made2.d._id,
    incoming = () => call(`/schools/${s2._id}/transfers`, "GET", D);
  assert.equal((await incoming()).d[0].records, undefined);
  const yes = { approve: "yes" };
  assert.equal((await call(`/schools/${s2._id}/transfers/${tid}/decision`, "POST", { ...D, body: yes })).s, 404);
  assert.equal((await call(`${S}/transfers/${tid}/release`, "POST", { ...D, body: yes })).s, 403);
  assert.equal((await call(`${S}/transfers/${tid}/release`, "POST", { ...A, body: yes })).s, 204);
  assert.equal((await incoming()).d[0].records.results[0].score, 16);
  assert.equal((await call(`/schools/${s2._id}/transfers/${tid}/decision`, "POST", { ...D, body: yes })).s, 204);
  const moved = (await call("/me/children", "GET", P)).d[0];
  assert.equal(moved.student.learnupId, kids[0].student.learnupId);
  assert.equal(moved.enrolment.schoolId._id, s2._id);
  assert.equal((await rec()).d.results.length, 1);
  const N = `/schools/${s2._id}`;
  assert.equal(
    (
      await call(`${N}/charges`, "POST", {
        ...D,
        body: { title: "Tuition", amount: 500, dueDate: "2027-01-15", studentId },
      })
    ).d.created,
    1,
  );
  assert.equal(
    (
      await call(`${N}/charges`, "POST", {
        ...D,
        body: { title: "Tuition", amount: 500, dueDate: "2027-01-15", studentId },
      })
    ).d.created,
    0,
  );
  assert.equal((await call(`${N}/finance`, "GET", A)).s, 403);
  const inv = (await call(`${N}/finance`, "GET", D)).d.invoices[0]._id;
  const pay = (amount, key) =>
    call(`${N}/invoices/${inv}/payments`, "POST", { ...D, body: { amount, method: "cash", key } });
  const k = "11111111-1111-4111-8111-111111111111";
  const paid = await pay(200, k);
  assert.equal(paid.s, 201);
  assert.equal((await pay(200, k)).s, 200);
  assert.equal((await pay(301, "22222222-2222-4222-8222-222222222222")).s, 400);
  const owed = async () => (await call(`/me/children/${studentId}/fees`, "GET", P)).d.invoices[0].paid;
  assert.equal(await owed(), 20000);
  assert.equal(
    (await call(`${N}/payments/${paid.d._id}/reverse`, "POST", { ...D, body: { reason: "Entered twice" } })).s,
    204,
  );
  assert.equal(await owed(), 0);
  assert.ok((await call("/notifications", "GET", P)).d.some((n) => n.title === "Payment recorded"));
  const root = { token: admin.d.accessToken },
    L = `${S}/lists`;
  const prod = (
    await call("/platform/products", "POST", {
      ...root,
      body: { name: "Book", category: "Textbooks", price: 10, stock: 2, supplier: "Hidden" },
    })
  ).d;
  assert.equal((await call("/products", "GET", P)).d[0].supplier, undefined);
  const c2 = (await call(`${N}/classes`, "POST", { ...D, body: { name: "Class 2", year: "2026/2027" } })).d;
  await call(`${N}/classes/${c2._id}/setup`, "POST", { ...D, body: { studentId } });
  const l = (await call(`${N}/lists`, "POST", { ...D, body: { classId: c2._id, term: "Term 2" } })).d;
  await call(`${N}/lists/${l._id}/items`, "POST", { ...D, body: { name: "Book", quantity: 1, productId: prod._id } });
  assert.equal((await call(`${N}/lists/${l._id}/status`, "POST", { ...A, body: { status: "published" } })).s, 403);
  await call(`${N}/lists/${l._id}/status`, "POST", { ...D, body: { status: "published" } });
  const buy = (quantity) =>
    call("/orders", "POST", {
      ...P,
      body: { studentId, fulfilment: "collection", items: [{ productId: prod._id, quantity }] },
    });
  assert.equal((await buy(3)).s, 409);
  const o = await buy(2);
  assert.equal(o.d.total, 2000);
  assert.equal((await call(`/orders/${o.d._id}/cancel`, "POST", P)).s, 204);
  const o2 = await buy(1);
  assert.equal(o2.s, 201);
  await call(`/platform/orders/${o2.d._id}/status`, "POST", { ...root, body: { status: "completed" } });
  assert.equal((await call(`/me/children/${studentId}/lists`, "GET", P)).d[0].done.length, 1);
  const soon = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  assert.equal(
    (await call(`${N}/events`, "POST", { ...D, body: { title: "Sports day", type: "sports", start: soon } })).s,
    201,
  );
  assert.equal((await call(`/me/children/${studentId}/events`, "GET", P)).d[0].title, "Sports day");
  const driver = await reg("076000007"),
    V = { token: driver.d.accessToken };
  await call(`${N}/members`, "POST", { ...D, body: { phone: "076000007", role: "transport" } });
  const providerId = (await call("/auth/me", "GET", V)).d._id;
  const route = (
    await call(`${N}/routes`, "POST", {
      ...D,
      body: { providerId, name: "North", pickup: "Market", dropoff: "School", time: "07:00", seats: 1, price: 50 },
    })
  ).d;
  const sub = await call(`/me/children/${studentId}/transport`, "POST", { ...P, body: { routeId: route._id } });
  assert.equal(sub.s, 201);
  const act = (action) => call(`${N}/subscriptions/${sub.d._id}`, "POST", { ...V, body: { action } });
  assert.equal((await act("picked_up")).s, 409);
  assert.equal((await act("approve")).s, 204);
  assert.equal((await act("picked_up")).s, 204);
  assert.equal((await call(`/transport/${sub.d._id}/cancel`, "POST", P)).s, 204);
  assert.equal((await call(`${N}/transport`, "GET", V)).d.routes[0].taken, 0);
  assert.equal(
    (await call(`/platform/products/${prod._id}/restock`, "POST", { ...root, body: { quantity: 5 } })).d.stock,
    6,
  );
  assert.equal((await call("/platform/overview", "GET", A)).s, 403);
  const code = (await call("/platform/users", "POST", { ...root, body: { phone: "076000004", action: "reset" } })).d
    .code;
  const reset = () => call("/auth/reset", "POST", { body: { phone: "076000004", code, password: "newpassword1" } });
  assert.equal((await reset()).s, 204);
  assert.equal((await reset()).s, 400);
  await call("/platform/users", "POST", { ...root, body: { phone: "076000004", action: "disable" } });
  assert.equal((await call("/auth/me", "GET", { token: stranger.d.accessToken })).s, 401);
  const getCode = () => call(`/me/children/${studentId}/activation`, "POST", P);
  assert.equal((await getCode()).s, 403);
  await call(`${N}/profile`, "PATCH", { ...D, body: { studentAccounts: "true" } });
  const luid = kids[0].student.learnupId,
    secret = (await getCode()).d.code;
  const activate = () =>
    call("/public/activate", "POST", { body: { learnupId: luid, code: secret, password: "studentpass1" } });
  assert.equal((await activate()).s, 204);
  assert.equal((await activate()).s, 400);
  const kid = await call("/auth/login", "POST", { body: { phone: luid, password: "studentpass1" } }),
    K = { token: kid.d.accessToken };
  const home = await call("/student/me", "GET", K);
  assert.equal(home.d.reports[0].subjects[0].percent, 80);
  assert.equal((await call("/schools", "POST", { ...K, body: {} })).s, 403);
  assert.equal((await call(`/me/children/${studentId}/fees`, "GET", K)).s, 403);
  assert.equal((await call(`/public/verify/${home.d.student.verifyToken}`)).d.school, "New School");
  const staffList = (await call(`${S}/members`, "GET", A)).d,
    tm = staffList.find((x) => x.role === "teacher");
  assert.equal(
    (await call(`${S}/members/${tm._id}/whatsapp`, "PUT", { ...A, body: { whatsapp: "076000005" } })).s,
    204,
  );
  await call(`${N}/classes/${c2._id}/timetable`, "POST", {
    ...D,
    body: { day: "Monday", start: "08:00", subject: "Maths" },
  });
  assert.equal((await call(`/me/children/${studentId}/class`, "GET", P)).d.timetable.length, 1);
  await call(`${N}/profile`, "PATCH", { ...D, body: { classesOffered: "Class 1", questions: "Previous school?" } });
  const apply = (extra) =>
    call("/applications", "POST", { ...P, body: { ...child, schoolId: s2._id, childName: "Second Child", ...extra } });
  assert.equal((await apply({})).s, 400);
  assert.equal((await apply({ classSought: "Class 9", answers: ["None"] })).s, 400);
  assert.equal((await apply({ answers: ["None"] })).s, 201);
  assert.equal((await call(`${S}/assessments/${made.d._id}`, "DELETE", A)).s, 204);
  await call(`${N}/profile`, "PATCH", { ...D, body: { studentAccounts: "false" } });
  assert.equal((await call("/student/me", "GET", K)).s, 403);
  assert.equal(
    (
      await call(`${N}/charges`, "POST", {
        ...D,
        body: { title: "Lab", amount: 100, dueDate: "2027-01-31", studentId, instalments: 3 },
      })
    ).d.created,
    3,
  );
  const lab = (await call(`/me/children/${studentId}/fees`, "GET", P)).d.invoices.filter((i) =>
    i.title.startsWith("Lab"),
  );
  assert.equal(
    lab.reduce((n, i) => n + i.amount, 0),
    10000,
  );
  assert.ok(lab.some((i) => i.dueDate === "2027-02-28"));
  const jpg = await fetch(`http://localhost:4999/api/v1${N}/photos`, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg", Authorization: `Bearer ${D.token}` },
    body: new Uint8Array([255, 216, 255, 224, 0]),
  });
  assert.equal(jpg.status, 201);
  assert.equal((await fetch(`http://localhost:4999/api/v1/public/photos/${(await jpg.json()).id}`)).status, 200);
  assert.equal((await call(`/platform/products/${prod._id}`, "PATCH", { ...root, body: { price: 12 } })).d.price, 1200);
  const o3 = await buy(1);
  const move = (status) => call(`/platform/orders/${o3.d._id}/status`, "POST", { ...root, body: { status } });
  await move("completed");
  assert.equal((await move("returned")).s, 404);
  assert.equal((await call(`/orders/${o3.d._id}/return`, "POST", P)).s, 204);
  const stock = async () => (await call("/products", "GET", P)).d[0].stock,
    before = await stock();
  assert.equal((await move("returned")).s, 204);
  assert.equal(await stock(), before + 1);
  assert.equal((await call(`${N}/reports`, "GET", D)).s, 200);
  assert.equal((await call(`${N}/reports`, "GET", P)).s, 403);
  const peek = () => call(`/platform/schools/${s2._id}/students`, "GET", root);
  assert.equal((await peek()).s, 403);
  assert.equal((await call(`${N}/support-access`, "POST", { ...D, body: { hours: 4 } })).s, 204);
  assert.equal((await peek()).d.length, 1);
  assert.equal(
    (
      await call("/push", "POST", {
        ...P,
        body: { endpoint: "https://evil.example/x", keys: { p256dh: "a", auth: "b" } },
      })
    ).s,
    400,
  );
  assert.equal((await call("/push/muted", "PUT", { ...P, body: { muted: ["fees"] } })).s, 204);
  const put = (path, token, body) =>
    fetch(`http://localhost:4999/api/v1${path}`, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg", Authorization: `Bearer ${token}` },
      body,
    });
  const img = new Uint8Array([255, 216, 255, 224, 0]);
  assert.equal((await put(`${N}/logo`, D.token, img)).status, 204);
  assert.equal((await put(`${N}/logo`, D.token, "nope")).status, 400);
  assert.equal((await put(`/platform/products/${prod._id}/image`, P.token, img)).status, 403);
  assert.equal((await put(`/platform/products/${prod._id}/image`, root.token, img)).status, 204);
  const prior = await fetch(
    `http://localhost:4999/api/v1/me/children/${studentId}/prior-records?previousSchool=Old&year=2024`,
    {
      method: "POST",
      headers: { "Content-Type": "application/pdf", Authorization: `Bearer ${P.token}` },
      body: "%PDF-1.4",
    },
  );
  assert.equal(prior.status, 201);
  const rid = (await prior.json())._id;
  const open = (token) =>
    fetch(`http://localhost:4999/api/v1/prior-records/${rid}`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await open(D.token)).status, 200);
  assert.equal((await open(A.token)).status, 404);
  const bill = await call("/platform/bills", "POST", {
    ...root,
    body: { schoolId: s2._id, amount: 100, coversUntil: "2027-12-31" },
  });
  assert.equal(bill.s, 201);
  assert.equal(
    (await call(`/platform/bills/${bill.d._id}/paid`, "POST", { ...root, body: { reference: "TX123" } })).s,
    204,
  );
  assert.equal((await call(`${N}/bills`, "GET", D)).d[0].reference, "TX123");
  assert.equal(
    (
      await call("/auth/register", "POST", {
        body: { name: "No Consent", phone: "076000099", password: "password123" },
      })
    ).s,
    400,
  );
  const gone = await reg("076000098"),
    del = () => call("/auth/delete", "POST", { token: gone.d.accessToken, body: { password: "password123" } });
  assert.equal((await del()).s, 204);
  assert.equal((await call("/auth/me", "GET", { token: gone.d.accessToken })).s, 401);
  assert.equal((await reg("076000098")).s, 201);
  const roster = () => call(`${N}/students`, "GET", D);
  assert.equal((await roster()).d.length, 1);
  assert.equal(
    (
      await call(`${N}/students/${studentId}`, "PATCH", {
        ...D,
        body: { fullName: "Corrected Name", reason: "Spelling" },
      })
    ).s,
    204,
  );
  const fee = (await call(`/me/children/${studentId}/fees`, "GET", P)).d.invoices.find((i) => !i.paid);
  assert.equal((await call(`${N}/invoices/${fee._id}`, "DELETE", D)).s, 204);
  assert.equal(
    (await call(`${N}/students/${studentId}/withdraw`, "POST", { ...D, body: { reason: "Moved away" } })).s,
    204,
  );
  assert.equal((await roster()).d.length, 0);
  const mine = (await call(`${N}/members`, "GET", D)).d;
  assert.equal((await call(`${N}/members/${mine.find((x) => x.role === "school_admin")._id}`, "DELETE", D)).s, 409);
  assert.equal((await call(`${N}/members/${mine.find((x) => x.role === "transport")._id}`, "DELETE", D)).s, 204);
  assert.ok((await call("/platform/sales", "GET", root)).d.length > 0);
  const term = { year: "2026/2027", name: "Term 1", start: "2026-09-01", end: "2026-12-18" };
  assert.equal((await call(`${N}/terms`, "POST", { ...D, body: term })).s, 201);
  assert.equal((await call(`${N}/terms`, "POST", { ...D, body: term })).s, 409);
  assert.equal(
    (await call(`${N}/classes`, "POST", { ...D, body: { name: "Class 1", year: "2026/2027", stream: "B" } })).d.name,
    "Class 1 B",
  );
  await call(`${N}/profile`, "PATCH", {
    ...D,
    body: { ageRules: "Class 1: 5-6", headline: "Welcome", sections: "Fees | Ask us", questions: "" },
  });
  assert.equal((await apply({ childName: "Too Old", dateOfBirth: "2010-01-01" })).s, 400);
  assert.equal((await call(`/public/site/${s2._id}`)).d.site.headline, "Welcome");
  assert.equal((await call(`${N}/students?page=2`, "GET", D)).d.length, 0);
  assert.equal((await call(`${N}/reports`, "GET", D)).s, 200);
  const times = [];
  for (let i = 0; i < 100; i++) {
    const t0 = performance.now();
    await call(
      ["/public/schools", `${N}/reports`, `${N}/finance`, "/notifications"][i % 4],
      "GET",
      i % 4 === 3 ? P : D,
    );
    times.push(performance.now() - t0);
  }
  console.log("API p95 ms (small test data):", times.sort((a, b) => a - b)[94].toFixed(0));
  const phone = await call("/push/device", "POST", {
    ...P,
    body: { deviceId: "33333333-3333-4333-8333-333333333333" },
  });
  assert.equal(phone.s, 200);
  const check = (token) =>
    fetch("http://localhost:4999/api/v1/device/alerts", { headers: { "X-Device-Token": token } });
  assert.equal((await check("wrong")).status, 401);
  await call(`${N}/events`, "POST", { ...D, body: { title: "Open day", type: "other", start: soon } });
  await call(`${N}/classes/${c2._id}/setup`, "POST", { ...D, body: { studentId } });
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const userId = new mongoose.Types.ObjectId((await call("/auth/me", "GET", P)).d._id);
  await mongoose.connection.collection("pushsubscriptions").insertOne({
    userId,
    endpoint: "https://localhost:4998/p",
    keys: { p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") },
  });
  const ticket = (await call("/support", "POST", { ...P, body: { subject: "Help", message: "Testing" } })).d;
  assert.equal((await call(`/platform/support/${ticket._id}`, "POST", { ...root, body: { reply: "Done" } })).s, 204);
  for (let i = 0; i < 50 && pushes.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(pushes.length, 2); // first attempt refused, retry delivered
  assert.equal(pushes[0]["content-encoding"], "aes128gcm");
  assert.match(pushes[0].authorization, /^vapid /);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(
    (
      await mongoose.connection
        .collection("notifications")
        .findOne({ userId, title: "Support reply", push: { $exists: true } })
    ).push,
    "sent",
  );
  assert.ok((await call("/notifications", "GET", P)).d.some((n) => !n.read && n.title === "Support reply"));
  assert.deepEqual((await (await check(phone.d.token)).json()).titles, ["Support reply"]);
  assert.deepEqual((await (await check(phone.d.token)).json()).titles, []);
  // signing out one device leaves the others working
  await call("/push/forget", "POST", { ...P, body: { endpoint: "https://localhost:4998/p" } });
  assert.equal(await mongoose.connection.collection("pushsubscriptions").countDocuments({ userId }), 0);
  assert.equal((await check(phone.d.token)).status, 200);
  await call("/push/forget", "POST", { ...P, body: { deviceId: "33333333-3333-4333-8333-333333333333" } });
  assert.equal((await check(phone.d.token)).status, 401);
  const exam = { subject: "Maths", date: "2027-03-01", start: "09:00", venue: "Hall" };
  assert.equal((await call(`${N}/classes/${c2._id}/exams`, "POST", { ...D, body: exam })).s, 201);
  assert.equal((await call(`${N}/classes/${c2._id}/exams`, "POST", { ...D, body: exam })).s, 409);
  assert.equal((await call(`${N}/classes/${c2._id}/exams`, "POST", { ...P, body: exam })).s, 403);
  assert.equal((await call(`${N}/students`, "GET")).s, 401);
  assert.equal((await call(`${N}/students`, "GET", { token: "forged.token.value" })).s, 401);
  assert.equal((await call("/auth/login", "POST", { body: { phone: { $ne: null }, password: { $ne: null } } })).s, 400);
  assert.equal((await call(`/public/schools?q=${encodeURIComponent("(.*)+$")}`)).s, 200);
  const badPdf = await fetch(
    `http://localhost:4999/api/v1/me/children/${studentId}/prior-records?previousSchool=Old&year=2024`,
    {
      method: "POST",
      headers: { "Content-Type": "application/pdf", Authorization: `Bearer ${P.token}` },
      body: "%PDF-1.4 /JavaScript",
    },
  );
  assert.equal(badPdf.status, 400);
  assert.equal(
    (
      await call("/platform/templates", "PUT", {
        ...root,
        body: { title: "Support reply", heading: "Help desk", body: "Answer: {message}" },
      })
    ).s,
    204,
  );
  const t2 = (await call("/support", "POST", { ...P, body: { subject: "Again", message: "Please" } })).d;
  await call(`/platform/support/${t2._id}`, "POST", { ...root, body: { reply: "Sorted" } });
  assert.ok(
    (await call("/notifications", "GET", P)).d.some((n) => n.title === "Help desk" && n.body === "Answer: Sorted"),
  );
  const mineSummary = await call(`${N}/summary`, "GET", D);
  assert.equal(mineSummary.s, 200);
  assert.equal(typeof mineSummary.d.owed, "number");
  assert.equal((await call(`${N}/summary`, "GET", P)).s, 403);
  const tSummary = (await call(`${S}/summary`, "GET", A)).d;
  assert.ok(Array.isArray(tSummary.setup));
  const csv = [
    { fullName: "Import One", dateOfBirth: "2018-05-05", gender: "Female", className: "Class 2" },
    { fullName: "Bad", dateOfBirth: "x", gender: "male", className: "Class 2" },
  ];
  const imp = (await call(`${N}/import`, "POST", { ...D, body: { rows: csv } })).d;
  assert.equal(imp.created.length, 1);
  assert.equal(imp.failed[0].line, 3);
  assert.equal(
    (await call(`${N}/import`, "POST", { ...D, body: { rows: csv.slice(0, 1) } })).d.failed[0].reason,
    "Already enrolled",
  );
  const claim = (dateOfBirth) =>
    call("/me/claim", "POST", {
      ...P,
      body: { learnupId: imp.created[0].learnupId, code: imp.created[0].code, dateOfBirth, relationship: "Aunt" },
    });
  assert.equal((await claim("2000-01-01")).s, 400);
  assert.equal((await claim("2018-05-05")).s, 204);
  assert.equal((await claim("2018-05-05")).s, 400);
  assert.equal((await call(`${N}/classes/${c2._id}/report-cards`, "GET", D)).s, 200);
  assert.equal((await call(`${N}/classes/${c2._id}/promote`, "POST", { ...P, body: { to: "graduate" } })).s, 403);
  assert.ok((await call(`${N}/classes/${c2._id}/promote`, "POST", { ...D, body: { to: "graduate" } })).d.moved >= 1);
  const { totp } = await import("../src/totp.ts").catch(() => ({}));
  const boss = await reg("076000050"),
    Z = { token: boss.d.accessToken };
  const mfaKey = (await call("/auth/mfa/setup", "POST", Z)).d.secret;
  const now = () => totp(mfaKey);
  assert.equal((await call("/auth/mfa/enable", "POST", { ...Z, body: { code: "000000x" } })).s, 401);
  assert.equal((await call("/auth/mfa/enable", "POST", { ...Z, body: { code: now() } })).s, 204);
  assert.equal((await call("/auth/login", "POST", { body: { phone: "076000050", password: "password123" } })).s, 401);
  assert.equal((await call(`${N}/export/fees`, "GET", D)).d[0][0], "Student");
  assert.equal((await call(`${N}/export/fees`, "GET", P)).s, 403);
  assert.equal((await call(`${N}/reset-code`, "POST", { ...D, body: { phone: "076000001" } })).s, 403);
  console.log("All checks passed");
} finally {
  pushService.close();
  await mongoose.disconnect();
  api.kill();
  await db.stop();
}
