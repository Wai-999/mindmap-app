"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { signIn } from "next-auth/react";
import { Loader2 } from "lucide-react";

import { loginSchema, type LoginInput } from "@/lib/validations/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ResendConfirmation } from "@/components/auth/resend-confirmation";
import { EMAIL_NOT_CONFIRMED } from "@/lib/auth-codes";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [formError, setFormError] = useState<string | null>(null);
  // 3w-5c: the right password for an address that isn't confirmed yet.
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
  });

  async function onSubmit(values: LoginInput) {
    setFormError(null);
    setUnconfirmed(null);
    const result = await signIn("credentials", {
      ...values,
      redirect: false,
    });

    if (result?.code === EMAIL_NOT_CONFIRMED) {
      setUnconfirmed(values.email);
      return;
    }
    if (result?.error) {
      setFormError("Invalid email or password.");
      return;
    }

    router.push("/dashboard");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Welcome back</CardTitle>
        <CardDescription>Sign in to access your mindmaps.</CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit(onSubmit)}>
        <CardContent className="flex flex-col gap-4">
          {searchParams.get("registered") && (
            <p className="bg-primary/10 text-primary rounded-md px-3 py-2 text-sm">
              Account created. Sign in to continue.
            </p>
          )}
          {searchParams.get("confirmed") && (
            <p className="bg-primary/10 text-primary rounded-md px-3 py-2 text-sm">
              Email confirmed. Sign in to continue.
            </p>
          )}
          {searchParams.get("reset") && (
            <p className="bg-primary/10 text-primary rounded-md px-3 py-2 text-sm">
              Password updated. Sign in with your new password.
            </p>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              {...register("email")}
            />
            {errors.email && (
              <p className="text-destructive text-sm">{errors.email.message}</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <Link
                href="/forgot-password"
                className="text-muted-foreground hover:text-foreground text-sm underline underline-offset-4"
              >
                Forgot password?
              </Link>
            </div>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              {...register("password")}
            />
            {errors.password && (
              <p className="text-destructive text-sm">{errors.password.message}</p>
            )}
          </div>
          {formError && <p className="text-destructive text-sm">{formError}</p>}
          {unconfirmed && (
            <div className="bg-muted flex flex-col gap-3 rounded-md p-3 text-sm">
              <p>
                Confirm your email first: open the link we sent to{" "}
                <span className="font-medium break-words">{unconfirmed}</span>.
              </p>
              <ResendConfirmation email={unconfirmed} />
            </div>
          )}
        </CardContent>
        <CardFooter className="flex flex-col gap-4">
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="size-4 animate-spin" />}
            Sign in
          </Button>
          <p className="text-muted-foreground text-center text-sm">
            Don&apos;t have an account?{" "}
            <Link
              href="/register"
              className="text-foreground underline underline-offset-4"
            >
              Sign up
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
