export type Gender = 'M' | 'F';
export type StudentStatus = '재학' | '휴학' | '전학' | '진급' | '새친구'; // 진급: 중등부로 올라감, 새친구: 교사 링크로 등록돼 확인 전

export interface Student {
    id: string;
    grade: string;
    classNum: number;
    number: number;
    name: string;
    gender: Gender;
    status: StudentStatus;
    // 부서 구조 (부서 기준 조회에서 채워짐)
    departmentId?: string | null;
    gradeId?: string | null;
    classId?: string | null;
    gradeLabel?: string; // 학년 이름 (학년 없는 부서는 빈 문자열)
    classLabel?: string; // 반 이름 (없으면 "미배정")
    order?: number; // 학년·반 표시 순서
    needsRegistration?: boolean; // 교적(ch2ch) 명단에 없어 등록이 필요
}

// 학생 조회 범위 — 부서(필수)와 학년·반(선택). classId 'none' = 반 미배정
export interface StudentScope {
    departmentId: string;
    gradeId?: string;
    classId?: string;
}

export type AttendanceStatus = boolean; // TRUE = 출석, FALSE = 결석

export interface AttendanceRecord {
    id: string;
    studentId: string;
    studentName?: string;
    date: string; // YYYY-MM-DD
    status: AttendanceStatus;
    reason?: string;
    timestamp: string; // ISO String
}

// 최근 52주 출석 그룹 — A 80% 이상, B 60%, C 40%, D 20% 이상, E 20% 미만
export type AttendanceGroup = 'A' | 'B' | 'C' | 'D' | 'E';

export interface AttendanceSummary {
    studentId: string;
    present: number;
    weeks: number; // 분모: 출석부를 쓴 주 중 이 학생의 첫 기록 이후 주
    rate: number | null; // 0~100, 소수 첫째 자리
    group: AttendanceGroup | null;
    absentStreak: number; // 최근 주부터 연속으로 출석하지 않은 주 수
}

export interface AttendanceSummaryResult {
    from: string;
    to: string;
    countedWeeks: number;
    summaries: AttendanceSummary[];
}

// 교적 엑셀 가져오기 결과 (개인정보 값 없이 이름·인원만)
export interface PrivateImportResult {
    totalRows: number;
    updated: number;
    looseMatches: string[];
    unmatched: string[];
    ambiguous: string[];
    duplicates: string[];
    studentsWithoutData: string[];
}

export interface AdminLog {
    id: number;
    action: 'import' | 'export' | 'promote' | 'link' | 'department' | 'report' | 'teacher';
    summary: string;
    count: number;
    createdAt: string;
}

export interface GradedPromotionGroup {
    fromDepartmentId: string;
    fromDepartmentName: string;
    fromGradeId: string;
    fromGradeName: string;
    toDepartmentId: string | null;
    toDepartmentName: string | null;
    toGradeId: string | null;
    toGradeName: string | null;
    action: 'promote' | 'graduate';
    count: number;
}

export interface UngradedCandidate {
    studentId: string;
    name: string;
    departmentId: string;
    departmentName: string;
    age: number | null;
    ageMax: number | null;
    suggested: boolean;
    defaultToDepartmentId: string | null;
    defaultToDepartmentName: string | null;
}

export interface PromotionPreview {
    year: number;
    alreadyPromoted: boolean;
    gradedGroups: GradedPromotionGroup[];
    ungradedCandidates: UngradedCandidate[];
    departments: { id: string; name: string }[];
}

export interface PromoteResult {
    year: number;
    graduated: number; // 마지막 학년(다음 부서 없음) → 졸업/진급
    moved: { from: string; to: string; count: number }[];
}

// 부서 (출석 링크는 있는지 여부만)
export interface DepartmentSummary {
    id: string;
    name: string;
    kind: 'school' | 'report_only';
    serviceTime: string | null;
    ageMin: number | null;
    ageMax: number | null;
    hasLink: boolean;
    linkCopyable: boolean; // 지금 링크를 다시 복사할 수 있음 (예전 방식 링크는 교체 필요)
    division: string;
}

// 교사 출석 링크 화면 데이터
export interface LinkRoster {
    department: { name: string };
    date: string;
    defaultDate: string;
    grades: { id: string; name: string }[];
    classes: { id: string; name: string }[];
    // 반 버튼 목록 (반 + 학년별 미배정). gradeId로 학년 버튼에 묶음, name은 학년을 뺀 반 이름("1반")
    options: { key: string; name: string; gradeId: string | null; count: number }[];
    classKey: string | null; // students를 불러온 반 (반을 고르기 전에는 null, students는 빈 배열)
    students: { id: string; name: string; gradeId: string | null; classId: string | null; status: string }[];
    attendance: Record<string, { status: boolean; reason: string | null }>;
    teachers: { id: string; name: string; mark: { status: boolean; reason: string | null } | null }[]; // 고른 반의 담당 선생님
}

// 부서 관리 화면 데이터 (GET /api/departments?detail=1)
export interface DepartmentDetail {
    id: string;
    name: string;
    kind: 'school' | 'report_only';
    serviceTime: string | null;
    ageMin: number | null;
    ageMax: number | null;
    hasLink: boolean;
    division: string;
    divisionId: string;
    sortOrder: number;
    nextDepartmentId: string | null;
    ch2chOrgName: string | null;
    archived: boolean;
    activeStudents: number;
    classes: { id: string; name: string }[];
    grades: { id: string; name: string }[];
}

export interface DepartmentOverview {
    divisions: { id: string; name: string }[];
    departments: DepartmentDetail[];
}

export interface TeacherInfo {
    id: string;
    departmentId: string;
    name: string;
    classId: string | null;
    role: string | null;
    phone: string | null;
    active: boolean;
    presentWeeks: number;
    totalWeeks: number;
    attendanceRate: number | null;
}

export interface TeacherAttendanceItem {
    teacherId: string;
    name: string;
    role: string | null;
    classId: string | null;
    present: boolean;
    reason: string;
}
