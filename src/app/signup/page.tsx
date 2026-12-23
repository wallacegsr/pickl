import Link from "next/link";
import { connection } from "next/server";
import AuthCard from "@/components/auth/AuthCard";
import SignupForm from "@/components/auth/SignupForm";
import { signupOpen } from "@/lib/signupSettings";

export const metadata = { title: "Sign up" };

export default async function SignupPage() {
  await connection();
  return (
    <AuthCard title="Pickl" tagline>
      {signupOpen() ? (
        <>
          <h5 className="mb-3 text-center">Create an account</h5>
          <SignupForm />
        </>
      ) : (
        <div className="text-center">
          <h5 className="mb-3">Sign-up is closed</h5>
          <p>Pickl is invitation only here. Ask the person who runs it to invite you.</p>
          <Link href="/login">Already have an account? Log in</Link>
        </div>
      )}
    </AuthCard>
  );
}
