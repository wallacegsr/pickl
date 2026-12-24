import { Suspense } from "react";
import { connection } from "next/server";
import { ForgetSavedLists } from "@/components/ShoppingKeeper";
import AuthCard from "@/components/auth/AuthCard";
import LoginForm from "@/components/auth/LoginForm";
import { signupOpen } from "@/lib/signupSettings";

export const metadata = { title: "Log in" };

export default async function LoginPage() {
  await connection();
  return (
    <AuthCard title="Pickl" tagline>
      <ForgetSavedLists />
      <Suspense fallback={null}>
        <LoginForm signupOpen={signupOpen()} />
      </Suspense>
    </AuthCard>
  );
}
