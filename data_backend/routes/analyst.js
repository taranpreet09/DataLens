import { Router } from 'express';
import authMiddleware from '../middleware/auth.js';
import Dataset from '../models/Dataset.js';
import { intelligenceConfig } from '../config/intelligence.js';
import { wrap } from './intelligence.js';
import { handleAnalystChat } from '../services/analystService.js';

const router = Router();

router.use(authMiddleware);

router.post('/chat', wrap(async (req, res) => {
  const cfg = intelligenceConfig();
  if (!cfg.enabled) {
    return res.status(503).json({
      code: 'INTELLIGENCE_DISABLED',
      message: 'Intelligence layer is disabled in this environment',
      retryable: false,
    });
  }

  const { dataset_id: datasetId, messages, dataset_summary: datasetSummary } = req.body || {};

  let dataset = null;
  if (datasetId && /^[a-f\d]{24}$/i.test(String(datasetId))) {
    dataset = await Dataset.findOne({ _id: datasetId, userId: req.userId });
  }

  if (!dataset && !datasetSummary) {
    return res.status(404).json({
      code: 'DATASET_NOT_FOUND',
      message: 'Dataset not found and no dataset_summary provided.',
      retryable: false,
    });
  }

  const result = await handleAnalystChat({
    dataset,
    datasetSummary,
    userId: req.userId,
    messages,
  });

  res.json(result);
}));

export default router;
