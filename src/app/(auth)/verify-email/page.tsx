import Link from "next/link";
import { MailCheck, MailX } from "lucide-react";

import { confirmEmailWithToken } from "@/lib/email-verification";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

// 3w-5c: where a sign-up confirmation link lands. Opening it confirms the address; opening
// it again (or after a mail scanner did) says the same.
export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const email = typeof token === "string" && token ? await confirmEmailWithToken(token) : null;

  if (email) {
    return (
      <Card>
        <CardHeader>
          <MailCheck className="text-primary size-8" />
          <CardTitle>Email confirmed</CardTitle>
          <CardDescription>
            <span className="text-foreground font-medium break-words">{email}</span> is confirmed. Sign in to
            start mapping.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button asChild className="w-full">
            <Link href="/login?confirmed=1">Sign in</Link>
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <MailX className="text-destructive size-8" />
        <CardTitle>This link didn&apos;t work</CardTitle>
        <CardDescription>
          It has expired or isn&apos;t complete. Sign in with your email and password, and we&apos;ll offer
          you a new one.
        </CardDescription>
      </CardHeader>
      <CardFooter>
        <Button asChild variant="outline" className="w-full">
          <Link href="/login">Go to sign in</Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
