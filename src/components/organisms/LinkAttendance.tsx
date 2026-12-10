"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Paper from "@mui/material/Paper";
import Chip from "@mui/material/Chip";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Alert from "@mui/material/Alert";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import MenuItem from "@mui/material/MenuItem";
import PersonAddIcon from "@mui/icons-material/PersonAdd";
import TypographyAtom from "@/components/atoms/TypographyAtom";
import { LinkRoster } from "@/types";

// 교사용 부서 출석 화면 (로그인 없이 부서 출석 링크로 접속)
// 학년 버튼 → 반 버튼을 눌러야 그 반 학생을 불러옴 (반을 고르기 전에는 학생 이름을 받지 않음)
// 학생이 없는 반은 버튼이 나오지 않음. 반 수는 학년마다 달라도 됨
// 바꾼 학생만 저장하고, 고른 반에서 기록이 없는 학생은 결석으로 채움(다른 선생님이 먼저 저장했으면 그대로 둠)
const UNASSIGNED = "__unassigned__";
const NO_GRADE = "__none__";
const REASONS = ["여행", "가족모임", "아픔", "시험/학원"];
// "기타"를 누르면 짧은 사유를 직접 적을 수 있음. 적은 글이 그대로 사유로 저장됨(비워 두면 "기타")
const OTHER = "기타";
const OTHER_MAX = 30;
const isOtherReason = (reason: string | null) => reason !== null && !REASONS.includes(reason);

type Mark = { status: boolean; reason: string | null };

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(
      body?.error || `요청 실패 (${res.status})`,
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return body as T;
}

function lastGradeKey(token: string) {
  return `nowkids-link-grade-${token.slice(0, 8)}`;
}

export default function LinkAttendance({ token }: { token: string }) {
  const [roster, setRoster] = useState<LinkRoster | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [gradeKey, setGradeKey] = useState<string | null>(null);
  const [marks, setMarks] = useState<Record<string, Mark>>({}); // 화면에서 바꾼 값 (studentId → 표시)
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [friendOpen, setFriendOpen] = useState(false);

  const classKey = roster?.classKey ?? null;

  // 날짜·반을 바꿀 때마다 그 반만 다시 불러옴 (cls가 없으면 반 목록만)
  const load = useCallback(
    async (d: string | null, cls: string | null) => {
      setLoading(true);
      try {
        const q = new URLSearchParams();
        if (d) q.set("date", d);
        if (cls) q.set("class", cls);
        const data = await api<LinkRoster>(
          `/api/link/${token}${q.size ? `?${q}` : ""}`,
        );
        setRoster(data);
        setDate(data.date);
        setMarks({});
      } catch (err) {
        setMessage({ type: "error", text: (err as Error).message });
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    load(null, null);
  }, [load]);

  const hasGrades = (roster?.grades.length ?? 0) > 0;
  const gradeOf = useCallback(
    (o: { gradeId: string | null }) => o.gradeId ?? NO_GRADE,
    [],
  );

  // 학년 버튼: 학생이 있는 반이 하나라도 있는 학년만 (학년이 없는 반이 있으면 "기타")
  const gradeButtons = useMemo(() => {
    if (!roster || !hasGrades) return [];
    const used = new Set(roster.options.map(gradeOf));
    const list = roster.grades
      .filter((g) => used.has(g.id))
      .map((g) => ({ key: g.id, name: g.name }));
    if (used.has(NO_GRADE)) list.push({ key: NO_GRADE, name: "기타" });
    return list;
  }, [roster, hasGrades, gradeOf]);

  // 학년은 하나만 있으면 바로 고르고, 아니면 지난번에 고른 학년을 기억 (학생은 반을 눌러야 불러옴)
  useEffect(() => {
    if (gradeButtons.length === 0 || gradeKey) return;
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(lastGradeKey(token));
    } catch {
      saved = null;
    }
    if (gradeButtons.length === 1) setGradeKey(gradeButtons[0].key);
    else if (gradeButtons.some((g) => g.key === saved)) setGradeKey(saved);
  }, [gradeButtons, gradeKey, token]);

  const classButtons = useMemo(() => {
    if (!roster) return [];
    if (!hasGrades) return roster.options;
    return gradeKey
      ? roster.options.filter((o) => gradeOf(o) === gradeKey)
      : [];
  }, [roster, hasGrades, gradeKey, gradeOf]);

  const stored = roster?.attendance ?? {};
  const current = (id: string): Mark | null => marks[id] ?? stored[id] ?? null;
  const visible = classKey ? (roster?.students ?? []) : [];
  const changedIds = Object.keys(marks).filter((id) => {
    const m = marks[id];
    const s = stored[id];
    return (
      !s || s.status !== m.status || (s.reason ?? null) !== (m.reason ?? null)
    );
  });

  const setMark = (id: string, mark: Mark) =>
    setMarks((prev) => ({ ...prev, [id]: mark }));

  const confirmDiscard = () =>
    changedIds.length === 0 ||
    confirm(
      "저장하지 않은 변경이 있습니다. 다른 곳으로 옮기면 사라집니다. 옮길까요?",
    );

  const selectGrade = (key: string) => {
    if (key === gradeKey || !confirmDiscard()) return;
    setGradeKey(key);
    try {
      localStorage.setItem(lastGradeKey(token), key);
    } catch {
      // 저장 안 되는 브라우저는 무시
    }
    // 다른 학년을 고르면 보던 반 학생은 내림
    if (classKey) load(date, null);
  };

  const selectClass = (key: string) => {
    if (key === classKey || !confirmDiscard()) return;
    load(date, key);
  };

  const changeDate = (d: string) => {
    if (!confirmDiscard()) return;
    load(d, classKey);
  };

  const save = async () => {
    if (!roster || !date || !classKey) return;
    setSaving(true);
    setMessage(null);
    try {
      // 고른 반에서 기록이 없는 학생은 결석으로 채움
      const fillAbsent = roster.students
        .filter((s) => !stored[s.id] && !changedIds.includes(s.id))
        .map((s) => s.id);
      const result = await api<{ saved: number; filled: number }>(
        `/api/link/${token}/attendance`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date,
            changes: changedIds.map((id) => ({
              studentId: id,
              status: marks[id].status,
              reason: marks[id].reason,
            })),
            fillAbsent,
          }),
        },
      );
      setMessage({
        type: "success",
        text: `저장했습니다 (변경 ${result.saved}명, 결석으로 채움 ${result.filled}명)`,
      });
      await load(date, classKey);
    } catch (err) {
      setMessage({
        type: "error",
        text: `저장 실패: ${(err as Error).message}`,
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading && !roster) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 10 }}>
        <CircularProgress />
      </Box>
    );
  }
  if (!roster) {
    return (
      <Alert severity="error" sx={{ m: 2 }}>
        {message?.text ?? "출석부를 불러오지 못했습니다."}
      </Alert>
    );
  }

  const presentCount = visible.filter((s) => current(s.id)?.status).length;
  const selectedClass = roster.options.find((o) => o.key === classKey);

  return (
    <Box sx={{ maxWidth: 560, mx: "auto", px: 2, pt: 2, pb: 12 }}>
      <TypographyAtom variant="h5" fontWeight="bold">
        {roster.department.name} 출석
      </TypographyAtom>
      <Stack
        direction="row"
        spacing={1}
        alignItems="center"
        sx={{ mt: 1, mb: 2 }}
      >
        <TextField
          type="date"
          size="small"
          value={date ?? ""}
          onChange={(e) => e.target.value && changeDate(e.target.value)}
        />
        {date !== roster.defaultDate && (
          <Button size="small" onClick={() => changeDate(roster.defaultDate)}>
            이번 주일로
          </Button>
        )}
      </Stack>

      {gradeButtons.length > 0 && (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 1.5 }}>
          {gradeButtons.map((g) => (
            <Button
              key={g.key}
              variant={g.key === gradeKey ? "contained" : "outlined"}
              onClick={() => selectGrade(g.key)}
              sx={{ minWidth: 72 }}
            >
              {g.name}
            </Button>
          ))}
        </Box>
      )}

      {classButtons.length > 0 && (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 2 }}>
          {classButtons.map((c) => (
            <Button
              key={c.key}
              size="small"
              color="secondary"
              variant={c.key === classKey ? "contained" : "outlined"}
              onClick={() => selectClass(c.key)}
              sx={{ minWidth: 64 }}
            >
              {c.name} ({c.count})
            </Button>
          ))}
        </Box>
      )}

      {message && (
        <Alert
          severity={message.type}
          sx={{ mb: 2 }}
          onClose={() => setMessage(null)}
        >
          {message.text}
        </Alert>
      )}

      {roster.options.length === 0 ? (
        <TypographyAtom variant="body2" color="text.secondary">
          출석할 학생이 없습니다.
        </TypographyAtom>
      ) : !classKey ? (
        <TypographyAtom variant="body2" color="text.secondary">
          {hasGrades && !gradeKey
            ? "학년을 먼저 골라 주세요."
            : "반을 골라 주세요."}
        </TypographyAtom>
      ) : loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
          <CircularProgress size={28} />
        </Box>
      ) : (
        <>
          <TypographyAtom variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {selectedClass
              ? `${gradeButtons.find((g) => g.key === gradeOf(selectedClass))?.name ?? ""} ${selectedClass.name}`.trim()
              : ""}
            {" · "}출석 {presentCount} / {visible.length}명
          </TypographyAtom>

          <Stack spacing={1}>
            {visible.map((s) => {
              const mark = current(s.id);
              const present = mark?.status === true;
              const changed = changedIds.includes(s.id);
              return (
                <Paper
                  key={s.id}
                  variant="outlined"
                  sx={{
                    p: 1.5,
                    borderColor: changed ? "warning.main" : undefined,
                  }}
                >
                  <Stack direction="row" alignItems="center" spacing={1}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <TypographyAtom variant="body1" fontWeight="bold" noWrap>
                        {s.name}
                      </TypographyAtom>
                      {s.status === "새친구" && (
                        <Chip
                          label="새친구"
                          size="small"
                          color="info"
                          sx={{ mt: 0.5 }}
                        />
                      )}
                    </Box>
                    <ToggleButtonGroup
                      exclusive
                      size="medium"
                      value={mark ? (present ? "in" : "out") : null}
                      onChange={(_, v) =>
                        v &&
                        setMark(s.id, {
                          status: v === "in",
                          reason: v === "in" ? null : (mark?.reason ?? null),
                        })
                      }
                    >
                      <ToggleButton value="in" color="success" sx={{ px: 2 }}>
                        출석
                      </ToggleButton>
                      <ToggleButton value="out" color="error" sx={{ px: 2 }}>
                        결석
                      </ToggleButton>
                    </ToggleButtonGroup>
                  </Stack>
                  {mark && !mark.status && (
                    <Stack
                      direction="row"
                      spacing={0.5}
                      sx={{ mt: 1, flexWrap: "wrap" }}
                      useFlexGap
                    >
                      {REASONS.map((r) => (
                        <Chip
                          key={r}
                          size="small"
                          label={r}
                          variant={mark.reason === r ? "filled" : "outlined"}
                          onClick={() =>
                            setMark(s.id, {
                              status: false,
                              reason: mark.reason === r ? null : r,
                            })
                          }
                        />
                      ))}
                      <Chip
                        size="small"
                        label={OTHER}
                        variant={isOtherReason(mark.reason) ? "filled" : "outlined"}
                        onClick={() =>
                          setMark(s.id, {
                            status: false,
                            reason: isOtherReason(mark.reason) ? null : OTHER,
                          })
                        }
                      />
                      {isOtherReason(mark.reason) && (
                        <TextField
                          size="small"
                          fullWidth
                          autoFocus
                          placeholder="사유를 짧게 적어 주세요"
                          value={mark.reason === OTHER ? "" : (mark.reason ?? "")}
                          onChange={(e) =>
                            setMark(s.id, {
                              status: false,
                              reason: e.target.value.trim() ? e.target.value.slice(0, OTHER_MAX) : OTHER,
                            })
                          }
                          slotProps={{ htmlInput: { maxLength: OTHER_MAX } }}
                          sx={{ mt: 0.5 }}
                        />
                      )}
                    </Stack>
                  )}
                </Paper>
              );
            })}
            {visible.length === 0 && (
              <TypographyAtom variant="body2" color="text.secondary">
                이 반에 학생이 없습니다.
              </TypographyAtom>
            )}
          </Stack>
        </>
      )}

      <Button
        startIcon={<PersonAddIcon />}
        sx={{ mt: 2 }}
        onClick={() => setFriendOpen(true)}
      >
        새 친구 등록
      </Button>

      <Paper
        elevation={6}
        sx={{ position: "fixed", left: 0, right: 0, bottom: 0, p: 1.5 }}
      >
        <Box sx={{ maxWidth: 560, mx: "auto" }}>
          <Button
            fullWidth
            size="large"
            variant="contained"
            disabled={saving || !classKey}
            onClick={save}
            startIcon={
              saving ? (
                <CircularProgress size={18} color="inherit" />
              ) : undefined
            }
          >
            {changedIds.length > 0
              ? `저장 (${changedIds.length}명 변경)`
              : "저장"}
          </Button>
        </Box>
      </Paper>

      <NewFriendDialog
        open={friendOpen}
        token={token}
        date={date ?? roster.defaultDate}
        classes={roster.classes}
        defaultClassId={
          classKey && !classKey.startsWith(UNASSIGNED) ? classKey : ""
        }
        defaultGradeId={
          classKey?.startsWith(`${UNASSIGNED}:`)
            ? classKey.slice(UNASSIGNED.length + 1)
            : gradeKey && gradeKey !== NO_GRADE
              ? gradeKey
              : ""
        }
        onClose={() => setFriendOpen(false)}
        onCreated={(name) => {
          setFriendOpen(false);
          setMessage({
            type: "success",
            text: `${name} 친구를 등록하고 출석으로 기록했습니다.`,
          });
          load(date, classKey);
        }}
      />
    </Box>
  );
}

function NewFriendDialog({
  open,
  token,
  date,
  classes,
  defaultClassId,
  defaultGradeId,
  onClose,
  onCreated,
}: {
  open: boolean;
  token: string;
  date: string;
  classes: { id: string; name: string }[];
  defaultClassId: string;
  defaultGradeId: string; // 학년별 미배정 탭에서 등록하면 그 학년으로
  onClose: () => void;
  onCreated: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [gender, setGender] = useState<"M" | "F" | null>(null);
  const [classId, setClassId] = useState(defaultClassId);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setBirthDate("");
      setGender(null);
      setClassId(defaultClassId);
      setError(null);
      setDuplicate(false);
    }
  }, [open, defaultClassId]);

  const submit = async (force: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/link/${token}/new-friend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          birthDate,
          gender,
          classId: classId || null,
          gradeId: classId ? null : defaultGradeId || null,
          date,
          force,
        }),
      });
      onCreated(name.trim());
    } catch (err) {
      const e = err as Error & { status?: number };
      setDuplicate(e.status === 409);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const ready = name.trim() && birthDate && gender;

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>새 친구 등록</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label="이름"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          <TextField
            label="생년월일"
            type="date"
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <ToggleButtonGroup
            exclusive
            value={gender}
            onChange={(_, v) => v && setGender(v)}
            fullWidth
          >
            <ToggleButton value="M">남</ToggleButton>
            <ToggleButton value="F">여</ToggleButton>
          </ToggleButtonGroup>
          <TextField
            select
            label="반"
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
          >
            <MenuItem value="">미배정</MenuItem>
            {classes.map((c) => (
              <MenuItem key={c.id} value={c.id}>
                {c.name}
              </MenuItem>
            ))}
          </TextField>
          {error && (
            <Alert severity={duplicate ? "warning" : "error"}>{error}</Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>취소</Button>
        {duplicate ? (
          <Button
            variant="contained"
            color="warning"
            disabled={busy}
            onClick={() => submit(true)}
          >
            다른 친구예요, 등록
          </Button>
        ) : (
          <Button
            variant="contained"
            disabled={!ready || busy}
            onClick={() => submit(false)}
          >
            등록하고 출석
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
