'use client';

import { useCallback, useRef, useState } from 'react';

// 관리자 비밀번호가 필요한 작업 실행 도우미
// - 비밀번호는 메모리에만 두고 브라우저 저장소에는 저장하지 않음 (새로고침하면 잊음)
// - 관리 화면 안의 모든 카드가 한 번 입력한 비밀번호를 같이 씀
// - 여러 카드가 동시에 물어도 입력 창은 하나만 뜸
// - 작업이 실패하면(틀린 비밀번호 등) 잊고 다음에 다시 물음

// 비밀번호를 물어야 하는지 한 번만 확인 (미리보기에서 임시로 끈 경우 바로 실행)
let modePromise: Promise<boolean> | null = null;
export function passwordRequired(): Promise<boolean> {
    modePromise ??= fetch('/api/auth-mode')
        .then((r) => r.json())
        .then((d: { passwordRequired: boolean }) => d.passwordRequired !== false)
        .catch(() => true);
    return modePromise;
}

let sharedPassword: string | null = null;
let pendingPassword: Promise<string> | null = null;

class PasswordCancelled extends Error {
    constructor() {
        super('비밀번호 입력을 취소했습니다.');
    }
}

// 관리자 API 헤더 (비밀번호에 한글이 있어도 되도록 인코딩)
export function adminHeaders(password: string): Record<string, string> {
    return { 'X-Admin-Password': encodeURIComponent(password) };
}

export function useAdminPassword() {
    const resolverRef = useRef<{
        resolve: (p: string) => void;
        reject: (e: Error) => void;
    } | null>(null);
    const [dialogOpen, setDialogOpen] = useState(false);

    const askPassword = useCallback((): Promise<string> => {
        if (sharedPassword) return Promise.resolve(sharedPassword);
        // 다른 카드가 이미 묻는 중이면 그 답을 같이 기다림
        if (pendingPassword) return pendingPassword;
        pendingPassword = new Promise<string>((resolve, reject) => {
            resolverRef.current = { resolve, reject };
            setDialogOpen(true);
        }).finally(() => {
            pendingPassword = null;
        });
        return pendingPassword;
    }, []);

    // action이 던진 오류는 호출한 쪽(onError)으로 전달. 입력 취소는 조용히 무시
    // 화면 불러오기(useEffect)에서도 쓰므로 함수가 바뀌지 않게 고정
    const withPassword = useCallback(
        async (action: (password: string) => Promise<void>, onError: (err: Error) => void) => {
            if (!(await passwordRequired())) {
                action('').catch(onError);
                return;
            }
            let password: string;
            try {
                password = await askPassword();
            } catch (err) {
                if (!(err instanceof PasswordCancelled)) onError(err as Error);
                return;
            }
            try {
                await action(password);
                sharedPassword = password;
            } catch (err) {
                // 비밀번호 문제일 때만 잊음 (입력값 오류 같은 다른 실패로 다시 묻지 않게)
                sharedPassword = /비밀번호|잠겼/.test((err as Error).message) ? null : password;
                onError(err as Error);
            }
        },
        [askPassword]
    );

    const dialogProps = {
        open: dialogOpen,
        onConfirm: (password: string) => {
            setDialogOpen(false);
            resolverRef.current?.resolve(password);
            resolverRef.current = null;
        },
        onCancel: () => {
            setDialogOpen(false);
            resolverRef.current?.reject(new PasswordCancelled());
            resolverRef.current = null;
        },
    };

    return { withPassword, dialogProps };
}
