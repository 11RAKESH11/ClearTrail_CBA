import { randomUUID } from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { SlidingWindowLimiter } from './auth/rate-limit';
import { SecretBox } from './auth/secret-box';
import { TokenService } from './auth/tokens';
import type { Db } from './db/database';
import { AppError, errorHandler, notFound } from './http/errors';
import type { Logger } from './logger';
import { accountRoutes } from './routes/accounts';
import { adminUserRoutes } from './routes/admin-users';
import { alertUpdateRoutes } from './routes/alert-updates';
import { alertRoutes } from './routes/alerts';
import { analyticsRoutes } from './routes/analytics';
import { approvalRoutes } from './routes/approvals';
import { auditRoutes } from './routes/audit';
import { authRoutes, meRoutes } from './routes/auth';
import { backtestRoutes, coverageRoutes } from './routes/backtests';
import { beneficiaryRoutes } from './routes/beneficiaries';
import { caseRoutes } from './routes/cases';
import { counterRoutes } from './routes/counter';
import { customerRoutes } from './routes/customers';
import { historyRoutes, transactionRoutes } from './routes/history';
import { moneyFlowRoutes } from './routes/money-flow';
import { networkRoutes } from './routes/network';
import { payeeNameRoutes } from './routes/payee-names';
import { paymentReportRoutes } from './routes/payment-reports';
import { paymentWarningRoutes } from './routes/payment-warnings';
import { refundRoutes } from './routes/refunds';
import { twoStepRoutes, twoStepStaffRoutes } from './routes/two-step';
import { postingRoutes } from './routes/posting';
import { restrictionRoutes } from './routes/restrictions';
import { ringRoutes } from './routes/rings';
import { replayRoutes } from './routes/replay';
import { ruleRoutes, ruleVersionRoutes } from './routes/rules';
import { systemRoutes } from './routes/system';

export interface AppSettings {
  jwtSecret: string;
  appOrigin: string;
  cookieSecure: boolean;
  trustProxy?: boolean;
  loginIpLimit: number;
  registerIpLimit: number;
}

export interface AppDeps {
  db: Db;
  logger: Logger;
  settings: AppSettings;
}

const REQUEST_ID =
  /^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|req-(?![a-z0-9]*\d{8})[a-z0-9]{1,12})$/i;
const FIFTEEN_MINUTES = 15 * 60 * 1000;

function routeOf(req: Request): string {
  const path = req.route?.path as unknown;
  return typeof path === 'string' ? `${req.baseUrl}${path}` : 'unmatched';
}

function requestLog(req: Request, res: Response, { responseTime }: { responseTime: number }) {
  return {
    method: req.method,
    route: routeOf(req),
    statusCode: res.statusCode,
    responseTime,
  };
}

export function createApp({ db, logger, settings }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  if (settings.trustProxy) app.set('trust proxy', 1);

  app.use(
    pinoHttp<Request, Response>({
      logger,
      quietReqLogger: true,
      quietResLogger: true,
      customSuccessObject: requestLog,
      customErrorObject: (req, res, _error, details) => requestLog(req, res, details),
      // Every open staff screen asks for alert updates every few seconds. Only failures are news.
      customLogLevel: (req, res) =>
        res.statusCode < 400 && routeOf(req) === '/api/v1/alerts/updates' ? 'debug' : 'info',
      genReqId: (req, res) => {
        const header = req.headers['x-request-id'];
        const id = typeof header === 'string' && REQUEST_ID.test(header) ? header : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
    }),
  );
  app.use(helmet());
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    res.vary('Origin');
    if (!origin) {
      next();
      return;
    }
    if (origin !== settings.appOrigin)
      throw new AppError(403, 'FORBIDDEN_ORIGIN', 'Request origin is not allowed.');
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Expose-Headers', 'Retry-After, X-Request-ID');
    if (req.method === 'OPTIONS' && req.get('Access-Control-Request-Method')) {
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, DELETE');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Idempotency-Key, X-Request-ID',
      );
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '100kb' }));

  const tokens = new TokenService(settings.jwtSecret);
  const secrets = new SecretBox(settings.jwtSecret);
  const api = express.Router();
  api.use('/system', systemRoutes(db, tokens));
  api.use(
    '/auth',
    authRoutes({
      db,
      tokens,
      secrets,
      appOrigin: settings.appOrigin,
      cookieSecure: settings.cookieSecure,
      loginLimiter: new SlidingWindowLimiter(settings.loginIpLimit, FIFTEEN_MINUTES),
      codeLimiter: new SlidingWindowLimiter(settings.loginIpLimit, FIFTEEN_MINUTES),
      registerLimiter: new SlidingWindowLimiter(settings.registerIpLimit, FIFTEEN_MINUTES),
    }),
  );
  api.use('/auth/two-step', twoStepRoutes(db, tokens, secrets));
  api.use('/me', meRoutes(db, tokens));
  api.use('/accounts', moneyFlowRoutes(db, tokens));
  api.use('/accounts', historyRoutes(db, tokens));
  api.use('/accounts', restrictionRoutes(db, tokens));
  api.use('/accounts', accountRoutes(db, tokens));
  api.use('/beneficiaries', payeeNameRoutes(db, tokens));
  api.use('/beneficiaries', beneficiaryRoutes(db, tokens));
  api.use('/customers', customerRoutes(db, tokens));
  api.use('/transfers', paymentWarningRoutes(db, tokens));
  api.use('/transfers', postingRoutes(db, tokens, 'transfer'));
  api.use('/cash-transactions', postingRoutes(db, tokens, 'cash'));
  api.use('/cash-transactions', counterRoutes(db, tokens));
  api.use('/transactions', paymentReportRoutes(db, tokens));
  api.use('/transactions', refundRoutes(db, tokens));
  api.use('/transactions', transactionRoutes(db, tokens));
  api.use('/alerts', alertUpdateRoutes(db, tokens));
  api.use('/alerts', replayRoutes(db, tokens));
  api.use('/alerts', alertRoutes(db, tokens));
  api.use('/approvals', approvalRoutes(db, tokens));
  api.use('/cases', caseRoutes(db, tokens));
  api.use('/network', networkRoutes(db, tokens));
  api.use('/rings', ringRoutes(db, tokens));
  api.use('/rules', ruleRoutes(db, tokens));
  api.use('/rule-versions', ruleVersionRoutes(db, tokens));
  api.use('/backtests', backtestRoutes(db, tokens));
  api.use('/analytics', coverageRoutes(db, tokens));
  api.use('/analytics', analyticsRoutes(db, tokens));
  api.use('/admin/users', adminUserRoutes(db, tokens));
  api.use(twoStepStaffRoutes(db, tokens));
  api.use(auditRoutes(db, tokens));
  app.use('/api/v1', api);

  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}

export function settingsFromConfig(config: {
  JWT_SECRET: string;
  APP_ORIGIN: string;
  COOKIE_SECURE: boolean;
  TRUST_PROXY: boolean;
  LOGIN_IP_LIMIT: number;
  REGISTER_IP_LIMIT: number;
}): AppSettings {
  return {
    jwtSecret: config.JWT_SECRET,
    appOrigin: config.APP_ORIGIN,
    cookieSecure: config.COOKIE_SECURE,
    trustProxy: config.TRUST_PROXY,
    loginIpLimit: config.LOGIN_IP_LIMIT,
    registerIpLimit: config.REGISTER_IP_LIMIT,
  };
}
