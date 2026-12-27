// Clicks through every role in a real browser. Run: npm run test:ui  (first time: npx playwright install chromium)
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

const OUT = new URL("./output", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const server = spawn(process.execPath, ["scripts/local.mjs"], {
  cwd: new URL("../../api", import.meta.url).pathname,
  stdio: "ignore",
  detached: true,
  env: { ...process.env, ADMIN_PHONE: "+23276000000", WEB_DIST: "../web/dist" },
});
let failed = 0;
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch("http://localhost:4000/health")).ok) break;
    } catch {}
    if (i > 300) throw new Error("API did not start");
    await new Promise((r) => setTimeout(r, 200));
  }

  const b = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined,
    args: process.env.CHROMIUM_ARGS ? JSON.parse(process.env.CHROMIUM_ARGS) : [],
  });
  const errs = [];
  const user = async (tag, phone) => {
    const x = await b.newContext({ viewport: { width: 360, height: 740 } }),
      p = await x.newPage();
    p.setDefaultTimeout(5000);
    await x.addInitScript(() =>
      new MutationObserver(() =>
        document.querySelectorAll("details:not([open])").forEach((d) => (d.open = true)),
      ).observe(document, { subtree: true, childList: true }),
    );
    p.on("requestfailed", (r) => errs.push(r.url() + " " + r.failure().errorText));
    p.on("pageerror", (e) => errs.push(tag + " " + e.message));
    p.on("dialog", (d) => {
      errs.push(tag + " dialog " + d.message());
      d.accept();
    });
    p.on("response", (r) => {
      if (r.status() >= 400 && !r.url().includes("favicon") && !r.url().includes("refresh"))
        errs.push(`${tag} ${r.status()} ${r.url().split("/api/v1")[1]}`);
    });
    await p.goto("http://localhost:4000/account");
    await p.getByText("Create an account").click();
    await p.getByLabel("Full name").fill(tag);
    await p.getByLabel("Phone number").fill(phone);
    await p.getByLabel("Password").fill("password123");
    await p.getByRole("checkbox").check();
    await p.getByRole("button", { name: "Create account" }).click();
    await p
      .getByRole("button", { name: "Sign out" })
      .waitFor()
      .catch(async (e) => {
        console.log(tag, errs, await p.locator("body").innerText());
        process.exit(1);
      });
    return p;
  };
  const nav = (p, n) =>
    p
      .getByRole("navigation")
      .getByRole("link", { name: n === "Alerts" ? /^Alerts/ : n, exact: true })
      .click();
  const form = (p, btn) =>
    p
      .locator("form")
      .filter({ has: p.getByRole("button", { name: btn, exact: true }) })
      .first();
  const press = (f, n) => f.getByRole("button", { name: n, exact: true }).click();
  const step = async (n, p, f) => {
    try {
      await f();
      await p.waitForTimeout(400);
      console.log("ok", n);
    } catch (e) {
      failed++;
      console.log("FAIL", n, e.message.split("\n").slice(0, 3).join(" | "));
      await p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
    }
  };
  const a = await user("admin", "076000000");
  await a.waitForTimeout(3500);
  await a.reload();
  const par = await user("parent", "076000010");
  await step("school", a, async () => {
    await nav(a, "Manage");
    const f = form(a, "Register school");
    await f.getByLabel("School name").fill("Ui School");
    await f.getByLabel("Town").fill("Bo");
    await f.getByLabel("District").fill("Bo");
    await f.getByLabel("Primary").check();
    await press(f, "Register school");
    await a.getByRole("heading", { name: "Ui School" }).waitFor();
  });
  await step("verify", a, async () => {
    await nav(a, "Account");
    await a.getByRole("button", { name: "Verify school" }).click();
    await a.getByText("None waiting").waitFor();
  });
  await step("apply", par, async () => {
    await nav(par, "Find schools");
    await par.getByRole("link", { name: /Ui School/ }).click();
    await par.getByRole("button", { name: "Apply for admission" }).click();
    const f = form(par, "Send to school");
    await f.getByLabel("Child’s full name").fill("Ami Kamara");
    await f.getByLabel("Date of birth").fill("2019-02-01");
    await f.getByLabel("Class applying for").fill("Class 1");
    await f.getByLabel("Your relationship").fill("Mother");
    await press(f, "Send to school");
    await par.getByText("Ami Kamara").waitFor();
  });
  await step("upload", par, async () => {
    await par
      .locator("input[type=file]")
      .setInputFiles({ name: "birth.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 x") });
    await par.getByText("Uploaded.").waitFor();
  });
  await step("approve", a, async () => {
    await nav(a, "Manage");
    await a.getByRole("link", { name: "Profile and applications" }).click();
    const f = form(a, "Save decision");
    await f.getByLabel("Decision").selectOption("approved");
    await press(f, "Save decision");
    await a.getByText(/Status: approved/).waitFor();
  });
  await step("class", a, async () => {
    await nav(a, "Manage");
    await a.getByRole("link", { name: "Classes" }).click();
    let f = form(a, "Create class");
    await f.getByLabel("Class name").fill("Class 1");
    await f.getByLabel("Academic year").fill("2026/2027");
    await press(f, "Create class");
    f = form(a, "Save assignment");
    await f.locator("select[name=classId]").selectOption({ index: 1 });
    await f.getByLabel("Place student").selectOption({ index: 1 });
    await press(f, "Save assignment");
    await a.getByRole("link", { name: /Class 1,/ }).click();
    f = form(a, "Save attendance");
    await f.getByLabel("Date").fill("2026-12-22");
    await f.getByLabel("Ami Kamara").selectOption("absent");
    await press(f, "Save attendance");
    await a.getByText("Attendance saved").waitFor();
  });
  await step("fees", a, async () => {
    await nav(a, "Manage");
    await a.getByRole("link", { name: "Fees" }).click();
    let f = form(a, "Charge fee");
    await f.getByLabel("Fee name").fill("Tuition");
    await f.getByLabel("Amount").fill("500");
    await f.getByLabel("First due date").fill("2027-01-15");
    await f.getByLabel("Or one student").selectOption({ index: 1 });
    await press(f, "Charge fee");
    f = form(a, "Record payment");
    await f.getByLabel("Amount received").fill("200");
    await press(f, "Record payment");
    await a.getByText(/RC-/).first().waitFor();
  });
  await step("parentview", par, async () => {
    await nav(par, "Children");
    await par.getByRole("tab", { name: "Results" }).first().click();
    await par.getByText("2026-12-22: absent").waitFor();
    await par.getByRole("tab", { name: "ID card" }).first().click();
    await par.getByAltText(/QR code/).waitFor();
    await par.getByRole("tab", { name: "Fees" }).first().click();
    const d = par.waitForEvent("download");
    await par.getByRole("button", { name: "Save receipt" }).click();
    await d;
    const w = await par.evaluate(() => document.documentElement.scrollWidth);
    if (w > 360) throw new Error("overflow " + w);
    await par.getByLabel(/unread/).waitFor();
    await nav(par, "Alerts");
    await par.getByText("Payment recorded").waitFor();
    await par.getByRole("button", { name: "Mark all as read" }).click();
    await par.getByLabel(/unread/).waitFor({ state: "detached" });
  });
  const t = await user("teacher", "076000020"),
    v = await user("driver", "076000030");
  const manage = async (l) => {
    await nav(a, "Manage");
    await a.getByRole("link", { name: l }).click();
  };
  await step("staff", a, async () => {
    await manage("Staff");
    for (const [ph, r] of [
      ["076000020", "teacher"],
      ["076000030", "transport"],
    ]) {
      const f = form(a, "Add staff member");
      await f.getByLabel("Their registered").fill(ph);
      await f.locator("select").selectOption(r);
      await press(f, "Add staff member");
      await a.waitForTimeout(500);
    }
    for (const p of [t, v]) {
      await p.reload();
      await nav(p, "Manage");
      await p.getByRole("button", { name: "Accept" }).click();
      await p
        .getByRole("link", { name: /Classes|Transport/ })
        .first()
        .waitFor();
    }
    await manage("Classes");
    const f = form(a, "Save assignment");
    await f.locator("select[name=classId]").selectOption({ index: 1 });
    await f.locator("select[name=teacherId]").selectOption({ index: 1 });
    await f.getByLabel("Subject").fill("Maths");
    await press(f, "Save assignment");
  });
  await step("teacher", t, async () => {
    await t.reload();
    await nav(t, "Manage");
    await t.getByRole("link", { name: "Classes" }).click();
    await t.getByRole("link", { name: /Class 1,/ }).click();
    const f = form(t, "Submit results");
    await f.getByLabel("Subject").selectOption("Maths");
    await f.getByLabel("Term").fill("1");
    await f.getByLabel("Assessment name").fill("Test");
    await f.getByLabel("Marked out of").fill("20");
    await f.getByLabel("Ami Kamara").fill("15");
    await press(f, "Submit results");
    await t.getByText("Not published").waitFor();
  });
  await step("publish", a, async () => {
    await manage("Classes");
    await a.getByRole("link", { name: /Class 1,/ }).click();
    await a.getByRole("button", { name: "Publish to parents" }).click();
    await a.getByText(/\. Published/).waitFor();
  });
  await step("transport", a, async () => {
    await manage("Transport");
    const f = form(a, "Add route");
    for (const [l, x] of [
      ["Route name", "North"],
      ["Pickup point", "Market"],
      ["Drop-off", "School"],
      ["Pickup time", "07:00"],
      ["Seats", "5"],
      ["Monthly price", "50"],
    ])
      await f.getByLabel(l).fill(x);
    await press(f, "Add route");
    await a.getByText("North (0/5 seats)").waitFor();
    await nav(par, "Children");
    await par.getByRole("tab", { name: "Transport" }).first().click();
    await par.getByRole("button", { name: "Apply", exact: true }).click();
    await par.getByText(/Status: applied/).waitFor();
    await v.reload();
    await nav(v, "Manage");
    await v.getByRole("link", { name: "Transport" }).click();
    await v.getByRole("button", { name: "approve" }).click();
    await v.getByRole("button", { name: "picked up" }).click();
  });
  await step("lists", a, async () => {
    await manage("Term lists");
    await form(a, "Create list").getByLabel("Term").fill("2");
    await press(form(a, "Create list"), "Create list");
    const f = form(a, "Add item");
    await f.getByLabel("Item", { exact: true }).fill("Ruler");
    await f.getByLabel("Quantity").fill("1");
    await press(f, "Add item");
    await a.getByRole("button", { name: "Publish" }).click();
    await nav(par, "Children");
    await par.getByRole("tab", { name: "List" }).first().click();
    await par.getByLabel(/Ruler/).check();
    await par.getByText("1 of 1 bought").waitFor();
  });
  await step("shop", a, async () => {
    await nav(a, "Account");
    const f = a.locator("form").filter({ has: a.getByLabel("Supplier") });
    await f.getByLabel("Name", { exact: true }).fill("Bag");
    await f.getByLabel("Category").fill("Bags");
    await f.getByLabel("Price").fill("30");
    await f.getByLabel("Stock").fill("4");
    await press(f, "Add item");
    await a.waitForTimeout(500);
    await nav(par, "Shop");
    await par.getByLabel("Quantity of Bag").fill("1");
    await par.getByRole("button", { name: /Place order/ }).click();
    await par.getByText(/placed/).waitFor();
    await nav(a, "Children");
    await nav(a, "Account");
    await a.getByRole("button", { name: "Mark completed" }).click();
    await nav(par, "Alerts");
    await nav(par, "Shop");
    await par.getByRole("button", { name: "Request return" }).click();
    await par.getByText(/return_requested|return requested/).waitFor();
  });
  await step("student", a, async () => {
    await manage("Profile and applications");
    await form(a, "Save student login setting").locator("select").selectOption("true");
    await press(form(a, "Save student login setting"), "Save student login setting");
    await a.waitForTimeout(500);
    await nav(par, "Children");
    await par.getByRole("tab", { name: "ID card" }).first().click();
    await par.getByRole("button", { name: "Create student login code" }).click();
    const code = await par.getByRole("status").locator("b").innerText();
    const id = (await par.getByText(/^LU-/).first().innerText()).trim();
    const x = await b.newContext(),
      s = await x.newPage();
    s.setDefaultTimeout(5000);
    s.on("pageerror", (e) => errs.push("student " + e.message));
    await s.goto("http://localhost:4000/account");
    await s.getByRole("button", { name: "Activate a student login" }).click();
    const f = form(s, "Activate");
    await f.getByLabel("LearnUp ID").fill(id);
    await f.getByLabel("Code from").fill(code);
    await f.getByLabel("Choose a password").fill("studentpass1");
    await press(f, "Activate");
    await s.getByText("Login ready").waitFor();
    const g = form(s, "Sign in");
    await g.getByLabel("Phone number or").fill(id);
    await g.getByLabel("Password").fill("studentpass1");
    await press(g, "Sign in");
    await s.getByText("Maths: 75%").waitFor();
  });
  await step("reports", a, async () => {
    await manage("Reports");
    await a.getByText("Students by class").waitFor();
  });
  const h = await user("head", "076000040");
  await step("transfer", h, async () => {
    await nav(a, "Manage");
    await nav(a, "Account");
    const invite = form(a, "Invite a school");
    await invite.getByLabel("phone number").fill("076000040");
    await press(invite, "Invite a school");
    const code = await a.getByTestId("school-code").innerText();
    await nav(h, "Manage");
    const f = form(h, "Register school");
    await f.getByLabel("Registration code").fill(code);
    await f.getByLabel("School name").fill("Next School");
    await f.getByLabel("Town").fill("Kenema");
    await f.getByLabel("District").fill("Kenema");
    await f.getByLabel("Primary").check();
    await press(f, "Register school");
    await h.getByRole("heading", { name: "Next School" }).waitFor();
    await nav(a, "Children");
    await nav(a, "Account");
    await a.getByRole("button", { name: "Verify school" }).click();
    await a.getByText("None waiting").waitFor();
    await nav(par, "Children");
    await par.getByRole("tab", { name: "More" }).first().click();
    await par.getByRole("button", { name: "Transfer school" }).click();
    await par.getByLabel("New school name").fill("Next");
    await par.getByRole("button", { name: "Search schools" }).click();
    await par.getByLabel("Class applying for").fill("Class 2");
    await par.getByRole("button", { name: "Request transfer" }).click();
    await par.getByText(/Status: requested/).waitFor();
    await manage("Profile and applications");
    const g = form(a, "Send answer");
    await g.locator("select").selectOption("yes");
    await press(g, "Send answer");
    await a.getByText(/Status: released/).waitFor();
    await nav(h, "Account");
    await nav(h, "Manage");
    await h.getByRole("link", { name: "Profile and applications" }).click();
    const k = form(h, "Save decision");
    await k.locator("select").selectOption("yes");
    await press(k, "Save decision");
    await h.getByText(/Status: accepted/).waitFor();
  });
  await step("support", h, async () => {
    await nav(par, "Account");
    const f = form(par, "Send to support");
    await f.getByLabel("Subject").fill("Help");
    await f.getByLabel("What happened").fill("Testing");
    await press(f, "Send to support");
    await par.getByText("Help: Waiting").waitFor();
    await nav(a, "Children");
    await nav(a, "Account");
    const g = form(a, "Reply and close");
    await g.getByLabel("Reply").fill("Done");
    await press(g, "Reply and close");
    await nav(par, "Children");
    await nav(par, "Account");
    await par.getByText("Help: Done").waitFor();
  });
  await step("newscreens", h, async () => {
    await nav(h, "Manage");
    await h.getByRole("link", { name: "Students" }).click();
    const f = form(h, "Correct details");
    await f.getByLabel("Full name").fill("Ami S Kamara");
    await f.getByLabel("Reason").fill("Spelling");
    await press(f, "Correct details");
    await h.getByText(/Ami S Kamara,/).waitFor();
    await nav(a, "Manage");
    await a.getByRole("link", { name: "Fees" }).click();
    await a.getByRole("heading", { name: "School fees" }).waitFor();
    await nav(a, "Manage");
    await a.getByRole("link", { name: "Transport" }).click();
    await a.getByRole("heading", { name: "Transport" }).waitFor();
    await nav(a, "Manage");
    await a.getByRole("link", { name: "Staff" }).click();
    await a.getByRole("button", { name: "Remove from school" }).nth(1).click();
    await a.waitForTimeout(600);
    await nav(a, "Account");
    await a.getByText("Shop sales").waitFor();
    await a
      .getByText(/1 sold|No completed/)
      .first()
      .waitFor();
  });
  await nav(par, "Children");
  await par.getByRole("tab", { name: "Fees" }).first().click();
  await par.waitForTimeout(900);
  await par.screenshot({ path: `${OUT}/s1.png` });
  await step("dash", a, async () => {
    const x = await b.newContext({ viewport: { width: 360, height: 740 } }),
      d = await x.newPage();
    await d.goto("http://localhost:4000/account");
    await d.getByLabel("Phone number").fill("076000000");
    await d.getByLabel("Password").fill("password123");
    await d.getByRole("button", { name: "Sign in", exact: true }).click();
    await d.getByRole("button", { name: "Sign out" }).waitFor();
    await d.getByRole("navigation").getByRole("link", { name: "Manage" }).click();
    await d.getByText("Owed by families").waitFor();
    await d.screenshot({ path: `${OUT}/dash.png`, fullPage: true });
  });
  await step("import-and-offline", a, async () => {
    await nav(a, "Manage");
    await a.getByRole("link", { name: "Students" }).click();
    await a.locator("input[type=file]").setInputFiles({
      name: "s.csv",
      mimeType: "text/csv",
      buffer: Buffer.from('fullName,dateOfBirth,gender,className\n"Sesay, Musa",2018-04-02,male,Class 1\n'),
    });
    await a.getByText("1 added, 0 skipped").waitFor();
    await nav(a, "Manage");
    await a.getByRole("link", { name: "Classes" }).click();
    await a.getByRole("link", { name: /Class 1,/ }).click();
    const f = form(a, "Save attendance");
    await f.getByLabel("Date").fill("2026-12-21");
    await f.getByLabel("Sesay, Musa").selectOption("present");
    await a.context().setOffline(true);
    await press(f, "Save attendance");
    await a.getByText(/waiting to send/).waitFor();
    await a.context().setOffline(false);
    await a.getByText(/waiting to send/).waitFor({ state: "detached" });
  });
  await step("results-reports-claim-promote", a, async () => {
    await nav(a, "Manage");
    await a.getByRole("link", { name: "Students" }).click();
    await a.locator("input[type=file]").setInputFiles({
      name: "t.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("fullName,dateOfBirth,gender,className\nFatu Bangura,2018-09-09,female,Class 1\n"),
    });
    const href = await a.getByRole("link", { name: "Download parent codes now" }).getAttribute("href");
    const [, , learnupId, code] = decodeURIComponent(href.split(",").slice(1).join(","))
      .split("\n")[1]
      .replaceAll('"', "")
      .split(",");

    await nav(par, "Children");
    const claim = form(par, "Add my child with a school code");
    await claim.getByLabel("LearnUp ID").fill(learnupId);
    await claim.getByLabel("School code").fill(code);
    await claim.getByLabel("date of birth").fill("2018-09-09");
    await claim.getByLabel("relationship").fill("Uncle");
    await press(claim, "Add my child with a school code");
    await par.getByRole("heading", { name: "Fatu Bangura" }).waitFor();

    await nav(a, "Manage");
    await a.getByRole("link", { name: "Classes" }).click();
    const create = form(a, "Create class");
    await create.getByLabel("Class name").fill("Class 9");
    await create.getByLabel("Academic year").fill("2027/2028");
    await press(create, "Create class");
    await a.getByRole("link", { name: /Class 1,/ }).click();
    const bulk = form(a, "Enter results for all subjects");
    await bulk.getByLabel("Term").fill("3");
    await bulk.getByLabel("Assessment name").fill("Final");
    await bulk.getByLabel("Marked out of").fill("10");
    await bulk.getByLabel("Maths for Fatu Bangura").fill("9");
    await press(bulk, "Enter results for all subjects");
    await a.getByText("Maths: Final, 3. Not published").waitFor();
    await a.getByRole("button", { name: "Publish to parents" }).first().click();
    await a.getByText("Maths: Final, 3. Published").waitFor();
    await a.getByRole("link", { name: "Print class report cards" }).click();
    await a.getByText("90%").waitFor();
    await a.getByRole("link", { name: "Back to class" }).click();
    const promote = form(a, "End of year: promote class");
    await promote.getByLabel("Move to").selectOption({ label: "Class 9, 2027/2028" });
    await press(promote, "End of year: promote class");
    await a.getByText("No students placed in this class yet.").waitFor();
  });
  await step("logo-and-exports", a, async () => {
    await nav(a, "Manage");
    await a.getByRole("link", { name: "Logo" }).click();
    const png = await a.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      c.getContext("2d").fillRect(0, 0, 64, 64);
      return c.toDataURL("image/jpeg").split(",")[1];
    });
    await a
      .locator("input[type=file]")
      .setInputFiles({ name: "l.jpg", mimeType: "image/jpeg", buffer: Buffer.from(png, "base64") });
    await a.getByText("Saved.").waitFor();
    await a.getByRole("button", { name: "Show the new logo" }).click();
    await a.getByRole("img", { name: /logo/ }).waitFor();
    await nav(a, "Manage");
    await a.getByRole("link", { name: "Exports" }).click();
    const file = a.waitForEvent("download");
    await a.getByRole("button", { name: "fees" }).click();
    await file;
  });
  console.log(errs);
  if (failed) process.exitCode = 1;
  await b.close();
} finally {
  process.kill(-server.pid);
}
process.exit(failed ? 1 : 0);
