import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Role } from "@prisma/client";

const credsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  // JWT sessions: the Credentials provider cannot use database sessions, and we
  // need password login to work alongside Google.
  session: { strategy: "jwt" },
  trustHost: true,
  pages: { signIn: "/signin" },
  providers: [
    ...(process.env.AUTH_GOOGLE_ID
      ? [
          Google({
            clientId: process.env.AUTH_GOOGLE_ID,
            clientSecret: process.env.AUTH_GOOGLE_SECRET,
            allowDangerousEmailAccountLinking: true,
          }),
        ]
      : []),
    Credentials({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: async (raw) => {
        const parsed = credsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
        if (!user?.passwordHash) return null;
        const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
        if (!ok) return null;
        return { id: user.id, email: user.email, name: user.name, image: user.image };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger }) {
      // Role is read from the database on sign-in and then re-checked at most
      // every ROLE_TTL. The previous version queried on every refresh, which
      // meant a user lookup on literally every request — and with the app and
      // database in different regions that was a cross-country round trip
      // before any page could render.
      //
      // The trade is that a role change takes up to ROLE_TTL to take effect
      // rather than being instant. For a four-role internal tool that is the
      // right side of the trade; for anything with privilege escalation risk
      // it would not be.
      const ROLE_TTL = 5 * 60 * 1000;
      const now = Date.now();
      const stale = !token.roleCheckedAt || now - (token.roleCheckedAt as number) > ROLE_TTL;

      if (user || trigger === "update" || stale) {
        const email = user?.email ?? token.email;
        if (email) {
          const db = await prisma.user.findUnique({
            where: { email },
            select: { id: true, role: true, partnerId: true, name: true },
          });
          if (db) {
            token.sub = db.id;
            token.role = db.role;
            token.partnerId = db.partnerId;
            token.name = db.name;
            token.roleCheckedAt = now;
          }
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub as string;
        session.user.role = token.role as Role;
        session.user.partnerId = (token.partnerId as string | null) ?? null;
      }
      return session;
    },
  },
});
