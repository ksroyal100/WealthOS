import AuthForm from '@/components/auth-form';
import Link from 'next/link';

export const metadata = {
  title: 'Sign in | WealthOS',
  description: 'Sign in to your WealthOS account.',
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main className="auth-page">
      <div className="auth-container">
        <div className="auth-brand">
          <Link href="/" className="auth-brand-link">
            <span className="auth-brand-mark">W</span>
            <span>WealthOS</span>
          </Link>

          <span className="auth-brand-caption">
            FINANCIAL INTELLIGENCE FOR THE FUTURE
          </span>
        </div>

        <section className="authbox">
          <div className="auth-heading">
            <p className="auth-eyebrow">WELCOME BACK</p>
            <h1>Sign in to WealthOS.</h1>
            <p>
              Welcome back. Access your products, subscriptions
              and account from one secure place.
            </p>
          </div>

          <AuthForm mode="login" portal="customer" />

          <div className="auth-legal">
            Protected by WealthOS account security.
            <span>
              By continuing, you agree to our{' '}
              <Link href="/terms">Terms</Link> and{' '}
              <Link href="/privacy">Privacy Policy</Link>.
            </span>
          </div>
        </section>

        <footer className="auth-footer">
          <Link href="/">← Back to WealthOS</Link>
          <span>© {new Date().getFullYear()} WealthOS</span>
        </footer>
      </div>
    </main>
  );
}
