import type { Request, Response } from 'express';
import { createExpressApp } from '../server.ts';

const app = createExpressApp();

export default function handler(req: Request, res: Response) {
  return app(req, res);
}
