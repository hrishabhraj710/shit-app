import type { Project } from '@/types';

/** Realistic synthetic projects from distinct domains; deterministic, no secrets. */
export function syntheticProject(domain: 'inventory' | 'payments' | 'recommendations'): Project {
  const now = '2026-12-26T00:00:00.000Z';
  const base = {
    id: `proj-${domain}`,
    user_id: 'user-synthetic',
    current_difficulty: 1,
    created_at: now,
    updated_at: now,
    project_metadata: {
      raw_bullet_points: [],
      document_excerpts: [],
      claim_assessments: [],
    },
  };

  if (domain === 'inventory') {
    return {
      ...base,
      title: 'Inventory Optimization Engine',
      category: 'Operations Research',
      description: 'Replenishment planning for a multi-warehouse retailer using safety stock and demand forecasting.',
      technologies: ['Python', 'PostgreSQL', 'NumPy', 'Airflow'],
      extracted_content: {
        problem_statement: 'Stockouts and excess inventory across 12 warehouses.',
        objective: 'Reduce stockouts while lowering carrying cost.',
        technical_stack: ['Python', 'PostgreSQL', 'NumPy', 'Airflow'],
        tools_used: ['Airflow', 'PostgreSQL'],
        methodologies: ['Safety stock calculation', 'Moving average forecasting'],
        implementation_details: [
          'Computed safety stock from lead time and demand variability in Python.',
          'Scheduled daily replenishment runs with Airflow.',
          'Stored SKU-level demand history and reorder points in PostgreSQL.',
        ],
        important_concepts: ['Safety stock', 'Lead time', 'Demand variability', 'Reorder point', 'Service level'],
        quantitative_claims: ['Reduced stockouts by 32% across 12 warehouses'],
        numerical_values: ['32%', '12 warehouses'],
        results: ['Reduced stockouts by 32% across 12 warehouses'],
        assumptions: ['Demand is approximately stationary over a 30-day window'],
        interview_topics: ['Safety stock', 'Lead time', 'Demand variability', 'Replenishment strategy'],
      },
    };
  }

  if (domain === 'payments') {
    return {
      ...base,
      title: 'Payments Ledger API',
      category: 'Fintech',
      description: 'Idempotent payment ledger service with double-entry accounting and reconciliation.',
      technologies: ['TypeScript', 'Node.js', 'PostgreSQL', 'Redis'],
      extracted_content: {
        problem_statement: 'Duplicate charges and inconsistent ledger balances during retries.',
        objective: 'Guarantee exactly-once payment posting under network retries.',
        technical_stack: ['TypeScript', 'Node.js', 'PostgreSQL', 'Redis'],
        tools_used: ['Redis', 'PostgreSQL'],
        methodologies: ['Idempotency keys', 'Double-entry accounting', 'Optimistic locking'],
        implementation_details: [
          'Used idempotency keys in Redis to deduplicate retried payment requests.',
          'Persisted double-entry journal rows inside a single PostgreSQL transaction.',
          'Applied row-level locking to prevent concurrent balance drift.',
        ],
        important_concepts: ['Idempotency', 'Double-entry ledger', 'Transaction isolation', 'Reconciliation'],
        quantitative_claims: ['Processed 420 requests per second at p95 latency of 85 ms'],
        numerical_values: ['420 requests per second', '85 ms'],
        results: ['Eliminated duplicate charges in production'],
        assumptions: ['Upstream payment gateway may retry for up to 24 hours'],
        interview_topics: ['Idempotency', 'Transaction isolation', 'Reconciliation', 'Latency'],
      },
    };
  }

  return {
    ...base,
    title: 'Recommendation Ranking Service',
    category: 'Machine Learning',
    description: 'Two-stage candidate retrieval and ranking for an e-commerce catalog.',
    technologies: ['Python', 'PyTorch', 'Faiss', 'Redis'],
    extracted_content: {
      problem_statement: 'Low click-through rate from popularity-only recommendations.',
      objective: 'Improve relevance while keeping p99 latency under 120 ms.',
      technical_stack: ['Python', 'PyTorch', 'Faiss', 'Redis'],
      tools_used: ['Faiss', 'Redis'],
      methodologies: ['Embedding retrieval', 'Two-stage ranking', 'Offline evaluation'],
      implementation_details: [
        'Built approximate nearest-neighbor retrieval with Faiss over item embeddings.',
        'Trained a PyTorch ranking model on click and conversion events.',
        'Cached hot user embeddings in Redis to reduce retrieval latency.',
      ],
      important_concepts: ['Embedding retrieval', 'Approximate nearest neighbors', 'Ranking model', 'Cold start'],
      quantitative_claims: ['Improved click-through rate by 18% at p99 latency of 110 ms'],
      numerical_values: ['18%', '110 ms'],
      results: ['Improved click-through rate by 18%'],
      assumptions: ['Catalog embeddings refresh hourly'],
      interview_topics: ['Embedding retrieval', 'Ranking', 'Cold start', 'Latency'],
    },
  };
}
