
import Link from 'next/link';
import AuthForm from '@/components/auth-form';

export const metadata = {
  title: 'Create your account | WealthOS',
  description: 'Create one account for WealthOS products and services.',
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
            <p className="auth-eyebrow">GET STARTED</p>
            <h1>One account. Your entire ecosystem.</h1>
            <p>
              Create your WealthOS account to discover products,
              manage subscriptions and access everything in one place.
            </p>
          </div>

          <AuthForm mode="register" portal="customer" />

          <div className="auth-legal">
            Your account is protected by WealthOS security.
            <span>
              By creating an account, you agree to our{' '}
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
