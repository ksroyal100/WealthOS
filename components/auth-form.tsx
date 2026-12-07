'use client';

import { useEffect, useState } from 'react';
import { browserClient } from '@/lib/supabase/browser';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  signIn,
  signUp,
  requestReset,
  updatePassword,
  resendConfirmation,
} from '@/lib/auth/actions';

type Mode = 'login' | 'register' | 'forgot' | 'reset';
type Portal = 'staff' | 'customer';

const schemas = {
  login: z.object({
    email: z.string().email('Enter a valid email'),
    password: z.string().min(1, 'Enter your password'),
  }),
  register: z.object({
    full_name: z.string().min(1, 'Enter your name'),
    email: z.string().email('Enter a valid email'),
    password: z.string().min(12, 'Use at least 12 characters'),
  }),
  forgot: z.object({
    email: z.string().email('Enter a valid email'),
  }),
  reset: z.object({
    password: z.string().min(12, 'Use at least 12 characters'),
  }),
};

const safeNext = (n: string | null) =>
  n && n.startsWith('/') && !n.startsWith('//') ? n : null;

const eyeIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const eyeOffIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true">
    <path d="M3 3l18 18" />
    <path d="M10.6 10.6a2 2 0 002.8 2.8" />
    <path d="M9.9 5.2A10.8 10.8 0 0112 5c6.4 0 10 7 10 7a15 15 0 01-3.1 3.9" />
    <path d="M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7c1.3 0 2.5-.3 3.6-.8" />
  </svg>
);

const mailIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true">
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m3 7 9 6 9-6" />
  </svg>
);

const checkIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true">
    <path d="m5 12 4 4L19 6" />
  </svg>
);

export default function AuthForm({
  mode,
  portal,
}: {
  mode: Mode;
  portal: Portal;
}) {
  const [msg, setMsg] = useState<{
    t: 'ok' | 'err';
    s: string;
  } | null>(null);

  const [needsResend, setNeedsResend] = useState(false);
  const [done, setDone] = useState<{
    title: string;
    text: string;
    email?: string;
  } | null>(null);

  const [resent, setResent] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resending, setResending] = useState(false);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<any>({
    resolver: zodResolver(schemas[mode] as any),
  });

  const staff = portal === 'staff';
  const base = staff ? '/command-center' : '/account';

  useEffect(() => {
    if (staff || mode === 'reset') return;

    browserClient()
      .auth.getSession()
      .then(({ data }) => {
        if (data.session) {
          window.location.replace('/account');
        }
      });
  }, [staff, mode]);

  const c = staff
    ? {
        input:
          'mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 font-normal outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10',
        field: 'block text-sm font-medium text-slate-800',
        btn:
          'w-full rounded-full bg-[#0A7A5C] p-3.5 font-semibold text-white transition hover:bg-[#08694f] disabled:cursor-not-allowed disabled:opacity-60',
        link: 'text-sm font-medium underline underline-offset-4',
      }
    : {
        input: 'input',
        field: 'field',
        btn: 'btn solid',
        link: 'back',
      };

  const onSubmit = handleSubmit(async (v) => {
    setMsg(null);
    setNeedsResend(false);

    const r =
      mode === 'login'
        ? await signIn(portal, v as any)
        : mode === 'register'
          ? await signUp(v as any)
          : mode === 'forgot'
            ? await requestReset(portal, v as any)
            : await updatePassword(v as any);

    if (r.error) {
      setMsg({ t: 'err', s: r.error });

      if (r.code === 'unconfirmed') {
        setNeedsResend(true);
      }
      return;
    }

    if (r.redirect) {
      window.location.href = r.redirect;
      return;
    }

    if (mode === 'login') {
      window.location.href =
        safeNext(
          new URLSearchParams(window.location.search).get('next')
        ) ?? (staff ? '/command-center' : '/account');
      return;
    }

    if (mode === 'reset') {
      window.location.href = staff ? '/command-center' : '/account';
      return;
    }

    if (mode === 'register') {
      setDone({
        title: 'Check your inbox',
        text: 'We sent a confirmation link to',
        email: String(v.email),
      });
      return;
    }

    if (mode === 'forgot') {
      setDone({
        title: 'Reset link sent',
        text: 'If an account exists for',
        email: String(v.email),
      });
    }
  });

  async function resend() {
    if (resending) return;

    setResending(true);
    setResent('');

    try {
      const r = await resendConfirmation({
        email: String(getValues('email') ?? ''),
      });

      setResent(r.error ?? r.message ?? 'Sent.');
    } catch {
      setResent('Unable to resend right now. Please try again.');
    } finally {
      setResending(false);
    }
  }

  const fld = (
    name: string,
    label: string,
    type = 'text',
    ac?: string
  ) => {
    const isPassword = type === 'password';

    return (
      <label className={`auth-field ${c.field}`} key={name}>
        <span className="auth-label">{label}</span>

        <span className="auth-input-wrap">
          <input
            type={
              isPassword && showPassword ? 'text' : type
            }
            autoComplete={ac}
            aria-invalid={!!errors[name]}
            aria-describedby={
              errors[name] ? `${name}-error` : undefined
            }
            {...register(name)}
            className={`${c.input} auth-control ${
              errors[name] ? 'auth-control-error' : ''
            }`}
          />

          {isPassword && (
            <button
              type="button"
              className="auth-password-toggle"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={
                showPassword ? 'Hide password' : 'Show password'
              }
            >
              <span>{showPassword ? eyeOffIcon : eyeIcon}</span>
            </button>
          )}
        </span>

        {errors[name] && (
          <span
            id={`${name}-error`}
            role="alert"
            className="auth-error"
          >
            {String(errors[name]?.message)}
          </span>
        )}
      </label>
    );
  };

  /* SUCCESS STATE */

  if (done) {
    return (
      <div className={`auth-success ${staff ? 'auth-staff' : ''}`} role="status">
        <div className="auth-success-icon">
          {mode === 'register' ? mailIcon : checkIcon}
        </div>

        <p className="auth-eyebrow">WEALTHOS ACCOUNT</p>

        <h2>{done.title}</h2>

        <p className="auth-success-text">
          {done.text} <strong>{done.email}</strong>.{' '}
          {mode === 'register'
            ? 'Click the link in that email to activate your account. It may take a minute to arrive and could land in your spam folder.'
            : 'If the account exists, you will receive a reset link. Please use it before it expires.'}
        </p>

        {mode === 'register' && (
          <div className="auth-resend">
            <button
              type="button"
              className="auth-secondary-btn"
              onClick={resend}
              disabled={resending}
            >
              {resending ? 'Sending…' : 'Resend confirmation email'}
            </button>

            {resent && (
              <p className="auth-feedback">{resent}</p>
            )}
          </div>
        )}

        <Link
          className="auth-back-link"
          href={`${base}/login`}
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className={`auth-form ${staff ? 'auth-staff' : ''}`}
    >
      <div className="auth-fields">
        {mode === 'register' &&
          fld('full_name', 'Full name', 'text', 'name')}

        {mode !== 'reset' &&
          fld(
            'email',
            staff ? 'Work email address' : 'Email address',
            'email',
            'email'
          )}

        {mode !== 'forgot' &&
          fld(
            'password',
            mode === 'reset' ? 'New password' : 'Password',
            'password',
            mode === 'login' ? 'current-password' : 'new-password'
          )}
      </div>

      {(mode === 'register' || mode === 'reset') && (
        <div className="auth-password-hint">
          <span className="auth-hint-icon">{checkIcon}</span>
          Use at least 12 characters. A long passphrase works well.
        </div>
      )}

      {mode === 'login' && (
        <div className="auth-forgot-row">
          <span />
          <Link href={`${base}/forgot`}>
            Forgot password?
          </Link>
        </div>
      )}

      {msg && (
        <div
          role={msg.t === 'err' ? 'alert' : 'status'}
          className={`auth-alert ${
            msg.t === 'err' ? 'auth-alert-error' : 'auth-alert-success'
          }`}
        >
          {msg.s}
        </div>
      )}

      {needsResend && (
        <div className="auth-resend-box">
          <p>Your email address has not been confirmed yet.</p>

          <button
            type="button"
            className="auth-secondary-btn"
            onClick={resend}
            disabled={resending}
          >
            {resending
              ? 'Sending…'
              : 'Resend confirmation email'}
          </button>

          {resent && <p className="auth-feedback">{resent}</p>}
        </div>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        className={`${c.btn} auth-submit`}
      >
        {isSubmitting ? (
          <>
            <span className="auth-spinner" aria-hidden="true" />
            Please wait…
          </>
        ) : (
          <>
            {{
              login: 'Sign in',
              register: 'Create account',
              forgot: 'Send reset link',
              reset: 'Set new password',
            }[mode]}
            <span aria-hidden="true">→</span>
          </>
        )}
      </button>

      <div className="auth-bottom">
        {mode === 'login' && !staff && (
          <p>
            New to WealthOS?{' '}
            <Link href="/account/register">
              Create an account
            </Link>
          </p>
        )}

        {(mode === 'register' || mode === 'forgot') && (
          <p>
            Already have an account?{' '}
            <Link href={`${base}/login`}>
              Sign in
            </Link>
          </p>
        )}

        {mode === 'reset' && (
          <p>
            <Link href={`${base}/login`}>
              Back to sign in
            </Link>
          </p>
        )}
      </div>
    </form>
  );
}
