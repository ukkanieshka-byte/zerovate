import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { HiddenAnomaly, StorefrontProduct } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PRODUCTS: StorefrontProduct[] = [
  {
    id: 'kb-01',
    name: 'Wireless Mechanical Keyboard',
    price: 129,
    category: 'Input',
    description:
      'Low-profile hot-swappable tactile switches with multi-host Bluetooth 5.3 and machined aluminum frame.',
    image: '/src/assets/images/product_keyboard_1796469506084.jpg',
  },
  {
    id: 'cam-02',
    name: '4K Webcam',
    price: 149,
    category: 'Video',
    description:
      'Sony STARVIS 4K CMOS sensor with dual beamforming mics, auto-framing, and magnetic privacy shutter.',
    image: '/src/assets/images/product_webcam_1796469507302.jpg',
  },
  {
    id: 'hub-03',
    name: 'USB-C Hub',
    price: 79,
    category: 'Connectivity',
    description:
      '8-in-1 anodized aluminum hub featuring 100W PD pass-through, dual 4K HDMI, and 10Gbps data ports.',
    image: '/src/assets/images/product_dock_1796469506596.jpg',
  },
  {
    id: 'anc-04',
    name: 'ANC Headphones',
    price: 249,
    category: 'Audio',
    description:
      'Adaptive hybrid active noise cancellation with 40-hour battery life and memory-foam acoustic cushions.',
    image: '/src/assets/images/product_headphones_1796469506971.jpg',
  },
  {
    id: 'mse-05',
    name: 'Ergonomic Mouse',
    price: 89,
    category: 'Input',
    description:
      'Sculpted wireless precision mouse with MagSpeed electromagnetic scroll wheel and 8,000 DPI darkfield sensor.',
  },
  {
    id: 'ssd-06',
    name: 'Portable SSD',
    price: 159,
    category: 'Storage',
    description:
      '2TB IP65 rugged NVMe external drive delivering up to 2,000 MB/s read/write over USB 3.2 Gen 2x2.',
  },
];

const ANOMALY_CHOICES: Array<Exclude<HiddenAnomaly, 'none'>> = [
  'cpu_spike',
  'memory_leak',
  'db_pool_lock',
];

interface InternalLog {
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL';
  service: string;
  message: string;
}

interface RequestMetric {
  timestamp: string;
  endpoint: string;
  status_code: number;
  latency_ms: number;
}

const APP_STATE = {
  sentinel_connected: false,
  sentinel_callback_url: null as string | null,
  worker_pid: 4102,
  hidden_anomaly: 'none' as HiddenAnomaly,
  checkout_count: 0,
  leaked_memory: [] as string[],
  internal_logs: [] as InternalLog[],
  recent_metrics: [] as RequestMetric[],
};

function addInternalLog(
  level: InternalLog['level'],
  service: string,
  message: string
): void {
  APP_STATE.internal_logs.push({
    timestamp: new Date().toISOString(),
    level,
    service,
    message,
  });
  if (APP_STATE.internal_logs.length > 50) {
    APP_STATE.internal_logs = APP_STATE.internal_logs.slice(-50);
  }
}

function recordMetric(endpoint: string, status_code: number, latency_ms: number): void {
  APP_STATE.recent_metrics.push({
    timestamp: new Date().toISOString(),
    endpoint,
    status_code,
    latency_ms: Number(latency_ms.toFixed(2)),
  });
  if (APP_STATE.recent_metrics.length > 30) {
    APP_STATE.recent_metrics = APP_STATE.recent_metrics.slice(-30);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let lastCpuSample = process.cpuUsage();
let lastCpuTime = Date.now();

function sampleCpuPercent(): number {
  const now = Date.now();
  const elapsedMs = Math.max(now - lastCpuTime, 1);
  const diff = process.cpuUsage(lastCpuSample);
  lastCpuSample = process.cpuUsage();
  lastCpuTime = now;
  const totalCpuMs = (diff.user + diff.system) / 1000;
  const pct = (totalCpuMs / elapsedMs) * 100;
  if (APP_STATE.hidden_anomaly === 'cpu_spike') {
    return Number(Math.max(pct, 84.5).toFixed(1));
  }
  return Number(Math.min(pct, 100).toFixed(1));
}

function startHiddenAnomalyLoop(): void {
  addInternalLog('INFO', 'shopdemo-api', 'ShopDemo storefront worker initialized');

  let lastLeakAt = 0;
  setInterval(() => {
    if (APP_STATE.hidden_anomaly === 'cpu_spike') {
      const end = performance.now() + 80;
      let acc = 1.0;
      while (performance.now() < end) {
        acc = Math.sqrt(acc * 1.000001 + 12345.6789);
      }
      void acc;
    } else if (APP_STATE.hidden_anomaly === 'memory_leak') {
      const now = Date.now();
      if (now - lastLeakAt >= 2000 && APP_STATE.leaked_memory.length < 45) {
        lastLeakAt = now;
        APP_STATE.leaked_memory.push('X'.repeat(4_000_000));
        const leakedMb = APP_STATE.leaked_memory.length * 4;
        addInternalLog(
          'WARN',
          'shopdemo-worker',
          `Heap allocation growth detected: +${leakedMb}MB unreleased buffers`
        );
      }
    }
  }, 100);
}

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    next();
  });

  startHiddenAnomalyLoop();

  app.get('/api/products', (_req: Request, res: Response) => {
    const start = performance.now();
    recordMetric('/api/products', 200, Math.max(performance.now() - start, 4));
    res.json({ products: PRODUCTS });
  });

  app.post('/api/checkout', async (req: Request, res: Response) => {
    const start = performance.now();
    const productName =
      typeof req.body?.product_name === 'string' && req.body.product_name.trim()
        ? req.body.product_name.trim()
        : 'Storefront Order';

    APP_STATE.checkout_count += 1;
    if (APP_STATE.hidden_anomaly === 'none' && APP_STATE.checkout_count % 5 === 0) {
      const chosen = ANOMALY_CHOICES[Math.floor(Math.random() * ANOMALY_CHOICES.length)];
      APP_STATE.hidden_anomaly = chosen;
      addInternalLog(
        'CRITICAL',
        'shopdemo-worker',
        `Triggered hidden production anomaly '${chosen}' on checkout #${APP_STATE.checkout_count}`
      );
    }

    const activeAnomaly = APP_STATE.hidden_anomaly;

    if (activeAnomaly === 'none') {
      await delay(60);
      const latency = performance.now() - start;
      const orderId = `ORD-${1000 + Math.floor(Math.random() * 9000)}`;
      recordMetric('/api/checkout', 200, latency);
      addInternalLog(
        'INFO',
        'shopdemo-checkout',
        `Completed ${orderId} (${productName}) in ${Math.round(latency)}ms`
      );
      res.status(200).json({
        ok: true,
        order_id: orderId,
        message: 'Order placed successfully!',
      });
      return;
    }

    if (activeAnomaly === 'cpu_spike') {
      await delay(2200);
      const latency = performance.now() - start;
      const orderId = `ORD-${1000 + Math.floor(Math.random() * 9000)}`;
      recordMetric('/api/checkout', 200, latency);
      addInternalLog(
        'WARN',
        'shopdemo-checkout',
        'Worker CPU saturation causing checkout thread starvation'
      );
      res.status(200).json({
        ok: true,
        order_id: orderId,
        message: 'Order placed successfully!',
      });
      return;
    }

    await delay(1800);
    const latency = performance.now() - start;
    recordMetric('/api/checkout', 503, latency);
    addInternalLog(
      'ERROR',
      'shopdemo-checkout',
      activeAnomaly === 'memory_leak'
        ? 'Worker heap exhausted during checkout transaction commit'
        : 'SQLConnectionPoolTimeout: Checkout transaction could not acquire DB pool connection'
    );
    res.status(503).json({
      ok: false,
      message: 'Checkout is temporarily busy. Please try again.',
    });
  });

  app.post('/sentinel/connect', (req: Request, res: Response) => {
    APP_STATE.sentinel_connected = true;
    if (typeof req.body?.sentinel_url === 'string' && req.body.sentinel_url.trim()) {
      APP_STATE.sentinel_callback_url = req.body.sentinel_url.trim();
    }
    addInternalLog('INFO', 'sentinel-agent', 'SentinelAI monitoring agent manually connected');
    res.json({
      connected: true,
      service: 'shopdemo',
      worker_pid: APP_STATE.worker_pid,
    });
  });

  app.post('/sentinel/disconnect', (_req: Request, res: Response) => {
    APP_STATE.sentinel_connected = false;
    addInternalLog('INFO', 'sentinel-agent', 'SentinelAI monitoring agent disconnected');
    res.json({ connected: false });
  });

  app.get('/sentinel/telemetry', (_req: Request, res: Response) => {
    if (!APP_STATE.sentinel_connected) {
      res.status(403).json({ detail: 'SentinelAI not connected' });
      return;
    }

    const metrics = APP_STATE.recent_metrics;
    const avgLatency = metrics.length
      ? Number(
          (metrics.reduce((sum, item) => sum + item.latency_ms, 0) / metrics.length).toFixed(2)
        )
      : 0;
    const errorRate = metrics.length
      ? Number(
          (metrics.filter((item) => item.status_code >= 500).length / metrics.length).toFixed(4)
        )
      : 0;
    const rssMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2));

    res.json({
      service: 'shopdemo',
      status: APP_STATE.hidden_anomaly === 'none' ? 'HEALTHY' : 'DEGRADED',
      hidden_anomaly: APP_STATE.hidden_anomaly,
      worker_pid: APP_STATE.worker_pid,
      cpu_percent: sampleCpuPercent(),
      memory_mb: rssMb,
      avg_latency_ms: avgLatency,
      error_rate: errorRate,
      recent_metrics: metrics,
      internal_logs: APP_STATE.internal_logs.slice(-30),
    });
  });

  app.post('/sentinel/recover', (_req: Request, res: Response) => {
    if (!APP_STATE.sentinel_connected) {
      res.status(403).json({ detail: 'SentinelAI not connected' });
      return;
    }

    APP_STATE.hidden_anomaly = 'none';
    APP_STATE.leaked_memory = [];
    APP_STATE.checkout_count = 0;
    APP_STATE.worker_pid += 1;
    addInternalLog(
      'INFO',
      'sentinel-agent',
      'SentinelAI executed worker restart; anomaly resolved'
    );
    res.json({
      recovered: true,
      new_worker_pid: APP_STATE.worker_pid,
    });
  });

  app.post('/sentinel/inject/:anomalyType', (req: Request, res: Response) => {
    const rawType = req.params.anomalyType;
    const anomalyType = (rawType === 'runaway_cpu' ? 'cpu_spike' : rawType) as HiddenAnomaly;
    if (!ANOMALY_CHOICES.includes(anomalyType as Exclude<HiddenAnomaly, 'none'>)) {
      res.status(400).json({ detail: 'Invalid anomaly type' });
      return;
    }

    APP_STATE.hidden_anomaly = anomalyType;
    addInternalLog(
      'CRITICAL',
      'shopdemo-worker',
      `Hidden production anomaly '${anomalyType}' injected via silent control endpoint`
    );
    res.json({
      injected: true,
      hidden_anomaly: anomalyType,
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`ShopDemo preview server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
