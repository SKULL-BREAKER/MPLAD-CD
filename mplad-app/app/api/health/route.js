import { existsSync } from 'fs';
import { join } from 'path';
import db from '../../../lib/db';

export const dynamic = 'force-dynamic'; // Prevent caching for health check

export async function GET() {
  try {
    const start = performance.now();

    // Test DB connection
    await db.$queryRaw`SELECT 1`;
    const dbLatency = Math.round(performance.now() - start);

    const geminiKey = process.env.GEMINI_API_KEY || '';
    const geminiConfigured = Boolean(geminiKey && geminiKey !== 'your-gemini-api-key');
    const smtpConfigured = Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
    const authConfigured = Boolean(process.env.NEXTAUTH_SECRET || process.env.JWT_SECRET);
    const mlModelReady = existsSync(join(process.cwd(), '..', 'mplad_ai', 'models', 'cost_model.json'));

    return new Response(JSON.stringify({
      status: 'UP',
      timestamp: new Date().toISOString(),
      database: 'CONNECTED',
      latency: `${dbLatency}ms`,
      integrations: {
        auth: { configured: authConfigured, nextAuthUrl: process.env.NEXTAUTH_URL || 'http://localhost:3000' },
        gemini: { configured: geminiConfigured, mode: geminiConfigured ? 'LIVE_API' : 'LOCAL_FALLBACK' },
        smtp: { configured: smtpConfigured, mode: smtpConfigured ? 'SMTP_LIVE' : 'ETHEREAL_OR_LOCAL_DEV' },
        mlModel: { available: mlModelReady },
      },
      uptime: process.uptime(),
      memory: process.memoryUsage(),
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('[HealthCheck] Database connection failed:', error.message);
    return new Response(JSON.stringify({
      status: 'DOWN',
      timestamp: new Date().toISOString(),
      database: 'DISCONNECTED',
      error: error.message,
    }), {
      status: 503,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  }
}
