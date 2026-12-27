# LearnUp architecture

## System

React PWA → REST `/api/v1` (Express modular monolith) → MongoDB. Redis/BullMQ worker for notifications and reconciliation (Phase 6). Private object storage with signed URLs. Adapters: payments, WhatsApp, SMS, email, push, storage.
Module layout: routes → service → own models. Modules call each other's services, never each other's models.

## Module map and dependencies

| Module                                      | Depends on                         | Phase |
| ------------------------------------------- | ---------------------------------- | ----- |
| auth, users, schools, platform-admin, audit | —                                  | 1     |
| parents, students (directory, onboarding)   | auth, schools                      | 2     |
| admissions, staff, uploads                  | students                           | 3     |
| academics, attendance, assessments          | students, staff                    | 4     |
| transfers                                   | students, academics                | 5     |
| fees, payments, notifications               | students, schools                  | 6     |
| requirements, marketplace                   | academics, payments, notifications | 7     |
| calendar, transport                         | students, payments, notifications  | 8     |
| subscriptions, analytics                    | all                                | 9     |

## Data relationships (tenant data carries `schoolId`, indexed first)

- User 1—n SchoolMembership n—1 School; User 1—n RefreshSession
- Student (global, permanent learnupId) n—n User via ParentStudentRelationship (verified)
- Student 1—0..1 StudentAccount—User; Student 1—n Enrolment n—1 School (admission number, dates)
- School → AcademicYear → Term; Class → Stream; TeacherAssignment(teacher, class, subject); Timetable
- AdmissionApplication / StudentAccountApplication(parent, school); StudentTransfer(student, from, to)
- Attendance, Result, ReportCard, AcademicRecord(student, school, term; append-only corrections)
- FeeStructure → Invoice → Payment → Receipt (unique provider reference + idempotency key)
- RequirementList(school, class, term) → Item; Checklist(student, list)
- Product(category, supplier); Order → OrderItem; TransportProvider → Route → Subscription
- Notification, Announcement, CalendarEvent, SubscriptionPlan, AuditLog

## API

`/auth`, `/schools`, `/schools/:schoolId/{members,students,classes,admissions,fees,requirements,calendar}`, `/me/children`, `/transfers`, `/payments/webhooks/:provider`, `/marketplace`, `/transport`, `/platform`.

## Auth and permissions

- Phone + password (bcrypt). 15-minute access JWT; rotating refresh token in an httpOnly cookie, stored hashed; reuse revokes the family. OTP recovery arrives with the SMS adapter.
- School roles come from SchoolMembership, read on every request. Parent access comes from verified relationships.
- Roles: school_admin, management, admissions, finance, teacher (assigned classes only), transport; parent, student; platform_admin.
- platform_admin has no implicit access to school data; support access will be time-limited, approved and audited.

## Design system

Colours: navy #14233D, green #20A66A, background #F5F7FA, white, amber #F2B544, text #202938. Inter with system fallback; type 14/16/20/24/32. Spacing 4px scale; radius 8 controls, 16 cards; shadow `0 1px 3px #14233d1a`. Touch targets 44px. Navy text on green or amber buttons for contrast.
Components: button (primary, secondary, danger), labelled field with error, bottom nav on phones and sidebar on desktop, card, modal (bottom sheet on phones), table that stacks on phones, status chip with text, toast, empty state with one action, skeleton, offline banner.

## Journeys

- Enrolled child: find school → sign in → child details → school verifies → link, ID, one-time activation.
- New / early-years: school → configured form → documents → review → decision → student created.
- Transfer: parent → current school releases → destination decides → new enrolment, same ID.
- Fees: invoice → initiate → verified webhook → receipt.

## Phase plan

1 Foundation · 2 Discovery and onboarding · 3 Admissions · 4 Academics · 5 Transfers · 6 Finance and notifications · 7 Requirements and marketplace · 8 Calendar and transport · 9 Admin and launch.

## Phase 1 test

`cp apps/api/.env.example apps/api/.env`, set secrets, `npm install && npm run dev`.
Register → `POST /schools` → promote a user with `db.users.updateOne({phone},{$set:{platformAdmin:true}})` → verify school → add a member. A user from another school must get 403 on `/schools/:id/members`.
