import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import {
  listAiVisionModelsInputSchema,
  updateAiVisionConfigSchema,
} from '@hausverwaltung/shared';
import {
  getAiVisionConfigStatus,
  listAiVisionModels,
  testAiVisionConnection,
  updateAiVisionConfig,
} from '../services/aiVisionService.js';

export function registerAiVisionRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/settings/ai-vision', async () => {
    return getAiVisionConfigStatus(db);
  });

  app.put('/api/settings/ai-vision', async (request) => {
    const input = updateAiVisionConfigSchema.parse(request.body);
    return updateAiVisionConfig(db, input);
  });

  app.post('/api/settings/ai-vision/test', async () => {
    return testAiVisionConnection(db);
  });

  app.post('/api/settings/ai-vision/models', async (request) => {
    const input = listAiVisionModelsInputSchema.parse(request.body);
    return listAiVisionModels(db, input);
  });
}
