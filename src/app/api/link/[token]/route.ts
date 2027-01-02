import { NextRequest, NextResponse } from "next/server";
import { and, asc, count, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  attendanceRecords,
  classes,
  grades,
  students,
  teacherAttendance,
  teachers,
} from "@/lib/schema";
import { requireDate, withErrorHandling } from "@/lib/api-utils";
import { departmentFromToken } from "@/lib/department-link";
import { getSundayOfCurrentWeek } from "@/utils/dateUtils";

// GET /api/link/[token]?date=YYYY-MM-DD[&class=반키] — 교사 출석부
// - class 없이: 부서·학년·반 목록(학생이 있는 반만, 반별 인원 수) — 학생 이름은 반을 고른 뒤에만 보냄
// - class=반 id | __unassigned__ | __unassigned__:학년id: 그 반 학생(이름만)·그날 출석
// 개인정보(생년월일·연락처 등)는 돌려주지 않음
const ACTIVE = ["재학", "휴학", "새친구"];
const UNASSIGNED = "__unassigned__";

export const GET = withErrorHandling(
  async (
    req: NextRequest,
    { params }: { params: Promise<{ token: string }> },
  ) => {
    const { token } = await params;
    const dep = await departmentFromToken(token);
    const dateParam = req.nextUrl.searchParams.get("date");
    const date = dateParam
      ? requireDate(dateParam, "date")
      : getSundayOfCurrentWeek();
    const classKey = req.nextUrl.searchParams.get("class");

    const [classRows, gradeRows, counts] = await Promise.all([
      db
        .select({ id: classes.id, name: classes.name })
        .from(classes)
        .where(
          and(eq(classes.departmentId, dep.id), isNull(classes.archivedAt)),
        )
        .orderBy(asc(classes.sortOrder), asc(classes.name)),
      db
        .select({ id: grades.id, name: grades.name })
        .from(grades)
        .where(and(eq(grades.departmentId, dep.id), isNull(grades.archivedAt)))
        .orderBy(asc(grades.sortOrder)),
      db
        .select({
          classId: students.classId,
          gradeId: students.gradeId,
          n: count(),
        })
        .from(students)
        .where(
          and(
            eq(students.departmentId, dep.id),
            inArray(students.status, ACTIVE),
          ),
        )
        .groupBy(students.classId, students.gradeId),
    ]);

    // 반 목록: 설정된 반 + 반이 없는 학생이 있으면 (학년별) "미배정"
    const hasGrades = gradeRows.length > 0;
    const keyOf = (r: { classId: string | null; gradeId: string | null }) =>
      r.classId ??
      (hasGrades ? `${UNASSIGNED}:${r.gradeId ?? ""}` : UNASSIGNED);
    const countByKey = new Map<string, number>();
    for (const r of counts)
      countByKey.set(keyOf(r), (countByKey.get(keyOf(r)) ?? 0) + Number(r.n));
    // 반은 이름 앞의 학년으로 학년에 묶음 (예: "4학년 1반" → 4학년, 버튼에는 "1반")
    const gradeOfClass = (name: string) =>
      [...gradeRows]
        .sort((a, b) => b.name.length - a.name.length)
        .find((g) => name.startsWith(g.name)) ?? null;
    // 학생이 없는 반은 출석 화면에 보이지 않게 뺌 (반 수가 학년마다 다를 수 있음)
    const options: {
      key: string;
      name: string;
      gradeId: string | null;
      count: number;
    }[] = classRows
      .filter((c) => (countByKey.get(c.id) ?? 0) > 0)
      .map((c) => {
        const g = gradeOfClass(c.name);
        return {
          key: c.id,
          name: (g ? c.name.slice(g.name.length).trim() : c.name) || c.name,
          gradeId: g?.id ?? null,
          count: countByKey.get(c.id) ?? 0,
        };
      });
    if (!hasGrades) {
      if (countByKey.has(UNASSIGNED))
        options.push({
          key: UNASSIGNED,
          name: "미배정",
          gradeId: null,
          count: countByKey.get(UNASSIGNED)!,
        });
    } else {
      for (const g of [...gradeRows, { id: "", name: "학년 없음" }]) {
        const key = `${UNASSIGNED}:${g.id}`;
        if (countByKey.has(key)) {
          options.push({
            key,
            name: g.id ? "미배정" : "학년 없음",
            gradeId: g.id || null,
            count: countByKey.get(key)!,
          });
        }
      }
    }

    let studentRows: {
      id: string;
      name: string;
      gradeId: string | null;
      classId: string | null;
      status: string;
    }[] = [];
    if (classKey && options.some((o) => o.key === classKey)) {
      let scope;
      if (!classKey.startsWith(UNASSIGNED))
        scope = eq(students.classId, classKey);
      else if (classKey === UNASSIGNED) scope = isNull(students.classId);
      else {
        const gradeId = classKey.slice(UNASSIGNED.length + 1);
        scope = and(
          isNull(students.classId),
          gradeId ? eq(students.gradeId, gradeId) : isNull(students.gradeId),
        );
      }
      studentRows = await db
        .select({
          id: students.id,
          name: students.name,
          gradeId: students.gradeId,
          classId: students.classId,
          status: students.status,
        })
        .from(students)
        .where(
          and(
            eq(students.departmentId, dep.id),
            inArray(students.status, ACTIVE),
            scope,
          ),
        )
        .orderBy(asc(students.name));
    }

    const records = studentRows.length
      ? await db
          .select({
            studentId: attendanceRecords.studentId,
            status: attendanceRecords.status,
            reason: attendanceRecords.reason,
          })
          .from(attendanceRecords)
          .where(
            and(
              eq(attendanceRecords.date, date),
              inArray(
                attendanceRecords.studentId,
                studentRows.map((s) => s.id),
              ),
            ),
          )
      : [];

    // 고른 반의 담당 선생님과 그날 출결 (이름만)
    // 사유는 이 링크에서 적은 것만 돌려줌 — 교역자가 적은 사유(병결 등)는 링크 화면에 보이지 않게
    const teacherRows =
      studentRows.length && classKey && !classKey.startsWith(UNASSIGNED)
        ? await db
            .select({
              id: teachers.id,
              name: teachers.name,
              present: teacherAttendance.present,
              reason: teacherAttendance.reason,
              updatedBy: teacherAttendance.updatedBy,
            })
            .from(teachers)
            .leftJoin(
              teacherAttendance,
              and(
                eq(teacherAttendance.teacherId, teachers.id),
                eq(teacherAttendance.date, date),
              ),
            )
            .where(
              and(
                eq(teachers.departmentId, dep.id),
                eq(teachers.classId, classKey),
                eq(teachers.active, true),
              ),
            )
            .orderBy(asc(teachers.name))
        : [];

    const res = NextResponse.json({
      department: { name: dep.name },
      date,
      defaultDate: getSundayOfCurrentWeek(),
      grades: gradeRows,
      classes: classRows,
      options,
      classKey:
        classKey && options.some((o) => o.key === classKey) ? classKey : null,
      students: studentRows,
      teachers: teacherRows.map((t) => ({
        id: t.id,
        name: t.name,
        mark:
          t.present === null
            ? null
            : {
                status: t.present,
                reason: t.updatedBy === "link" ? t.reason : null,
              },
      })),
      attendance: Object.fromEntries(
        records.map((r) => [
          r.studentId,
          { status: r.status, reason: r.reason },
        ]),
      ),
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  },
);
