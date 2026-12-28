import { NextResponse } from "next/server";
import { AuthService } from "@/server/auth/AuthService";
import { apiError, jsonBody, publicOrigin, requireSameOrigin, setAuthCookies } from "@/server/auth/http";
import { rateLimitStrict, requestAddress } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { EmailService } from "@/server/auth/EmailService";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const limit = await rateLimitStrict(`register:${requestAddress(request)}`, 5, 15 * 60_000);
    if (!limit.allowed) return rateLimitRejection(limit, "Muitas tentativas. Aguarde antes de tentar novamente.");
    const input = await jsonBody<{ name: string; email: string; password: string; deviceId: string; deviceName: string }>(request);
    const result = await AuthService.register(input);
    let emailSent = false;
    let emailWarning: string | undefined;
    if (EmailService.configured()) {
      try {
        emailSent = await EmailService.sendVerification(input.email, result.verificationToken, publicOrigin(request));
      } catch (emailError) {
        console.error("[Auth Register] Falha ao enviar email de verificação (conta criada e sessão iniciada):", {
          message: emailError instanceof Error ? emailError.message : "Erro SMTP desconhecido",
          code: emailError && typeof emailError === "object" && "code" in emailError ? String(emailError.code) : undefined,
        });
        emailWarning = "Conta criada, mas não foi possível enviar o e-mail de verificação agora. Você já está conectado e pode reenviar depois.";
      }
    } else if (process.env.NODE_ENV === "production") {
      emailWarning = "Conta criada. O envio de e-mail de verificação ainda não está ativo neste ambiente.";
    }
    const response = NextResponse.json(
      {
        ok: true,
        emailSent,
        ...(emailWarning ? { emailWarning } : {}),
        verificationToken: process.env.NODE_ENV === "production" ? undefined : result.verificationToken,
        database: process.env.DATABASE_URL ? "postgres" : "development-memory",
      },
      { status: 201 },
    );
    setAuthCookies(response, result);
    return response;
  } catch (error) {
    return apiError(error);
  }
}
