import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';

const sourceDir = fileURLToPath(new URL('.', import.meta.url));
const indexHtml = readFileSync(`${sourceDir}/index.html`, 'utf8');
const appCss = readFileSync(`${sourceDir}/app.css`, 'utf8');
const appJs = readFileSync(`${sourceDir}/app.js`, 'utf8');
const tableName = process.env.TABLE_NAME || 'opsarena-local';
const bedrockModel = process.env.BEDROCK_MODEL_ID || 'amazon.nova-lite-v1:0';
const region = process.env.AWS_REGION || 'us-east-1';
const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region }));
const bedrock = new BedrockRuntimeClient({ region });

const now = () => new Date().toISOString();
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const id = (prefix) => `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 10)}`;

const baseActions = {
  database: [
    { id: 'enable_pooling', title: 'Introduce connection pooling', kind: 'recommended', icon: '◈', description: 'Put a managed pool between Lambda and PostgreSQL.', keywords: ['pool', 'proxy', 'rds proxy', 'connection pooling'], verdict: 'correct', points: 220, health: 30, errorRate: -24, latency: -3900, dbConnections: -48, event: 'Connection pooling absorbed the burst and released idle database sessions.', feedback: 'You addressed the bottleneck at its source: too many short-lived clients competing for a finite connection pool.' },
    { id: 'reduce_concurrency', title: 'Reduce Lambda concurrency', kind: 'recommended', icon: '⇣', description: 'Temporarily cap parallel invocations while you stabilize the database.', keywords: ['concurrency', 'throttle lambda', 'limit lambda', 'reserved concurrency'], verdict: 'correct', points: 170, health: 22, errorRate: -18, latency: -2600, dbConnections: -31, lambdaConcurrency: -28, event: 'Lambda concurrency was capped. Database pressure is falling.', feedback: 'A concurrency guard is a safe containment step while the underlying connection strategy is fixed.' },
    { id: 'increase_timeout', title: 'Increase Lambda timeout', kind: 'misleading', icon: '◷', description: 'Give slow requests more time before they fail.', keywords: ['timeout', 'time out'], verdict: 'incorrect', points: -100, health: -16, errorRate: 8, latency: 3100, dbConnections: 8, event: 'Longer-lived requests held connections open and increased queueing.', feedback: 'A timeout changes the symptom boundary, not the exhausted connection pool. It gave requests more time to consume scarce resources.' },
    { id: 'restart_database', title: 'Restart the database', kind: 'risky', icon: '↻', description: 'Force a restart to clear active sessions.', keywords: ['restart database', 'reboot database', 'restart rds'], verdict: 'risky', points: -80, health: -10, errorRate: 5, latency: 1500, dbConnections: -20, event: 'The restart dropped sessions, but caused a short availability gap.', feedback: 'Restarting can clear pressure, but it adds downtime and does not prevent the next connection storm.' }
  ],
  lambda: [
    { id: 'reduce_concurrency', title: 'Reduce Lambda concurrency', kind: 'recommended', icon: '⇣', description: 'Cap parallel work until the downstream dependency recovers.', keywords: ['concurrency', 'throttle lambda', 'limit lambda', 'reserved concurrency'], verdict: 'correct', points: 220, health: 30, errorRate: -25, latency: -4200, lambdaConcurrency: -52, event: 'Concurrency was contained. The throttling queue is draining.', feedback: 'You controlled the blast radius and returned demand to a level the dependency can serve.' },
    { id: 'increase_memory', title: 'Increase Lambda memory', kind: 'partial', icon: '⚡', description: 'Give each invocation more CPU to shorten execution time.', keywords: ['memory', 'cpu lambda', 'increase lambda'], verdict: 'partial', points: 70, health: 9, errorRate: -5, latency: -800, lambdaConcurrency: -10, event: 'Execution time improved slightly, but the concurrency ceiling is still being hit.', feedback: 'More memory can help CPU-bound handlers, but it does not remove a concurrency limit during a burst.' },
    { id: 'increase_timeout', title: 'Increase Lambda timeout', kind: 'misleading', icon: '◷', description: 'Let invocations wait longer for capacity.', keywords: ['timeout', 'time out'], verdict: 'incorrect', points: -100, health: -13, errorRate: 7, latency: 2600, lambdaConcurrency: 12, event: 'Invocations stayed active longer and the throttle queue grew.', feedback: 'Longer timeouts increase concurrent work. Contain the surge before tuning execution limits.' },
    { id: 'retry_requests', title: 'Increase client retries', kind: 'risky', icon: '↗', description: 'Retry failed requests from the client.', keywords: ['retry', 'retries'], verdict: 'risky', points: -80, health: -12, errorRate: 5, latency: 1700, lambdaConcurrency: 18, event: 'Retries amplified the traffic spike and produced more throttles.', feedback: 'Retries need backoff and a healthy dependency. Unbounded retries create a retry storm.' }
  ],
  compute: [
    { id: 'scale_out', title: 'Scale out the Auto Scaling group', kind: 'recommended', icon: '＋', description: 'Add capacity while the request surge is active.', keywords: ['scale out', 'scale up', 'autoscaling', 'auto scaling', 'add instances'], verdict: 'correct', points: 190, health: 26, errorRate: -22, latency: -3500, cpu: -38, event: 'Two instances joined the target group and CPU is returning to normal.', feedback: 'You matched capacity to demand and gave the service room to recover.' },
    { id: 'rollback_release', title: 'Roll back the latest release', kind: 'recommended', icon: '⟲', description: 'Return the fleet to the last known-good application version.', keywords: ['rollback', 'roll back', 'revert release', 'revert deployment'], verdict: 'correct', points: 220, health: 31, errorRate: -25, latency: -3800, cpu: -28, event: 'The previous release is serving traffic. Erroring requests are falling.', feedback: 'A recent change plus resource saturation made rollback the fastest safe recovery move.' },
    { id: 'restart_instances', title: 'Restart the busiest instances', kind: 'risky', icon: '↻', description: 'Recycle instances showing the highest CPU.', keywords: ['restart', 'reboot', 'instances'], verdict: 'risky', points: -70, health: -7, errorRate: 3, latency: 900, cpu: -8, event: 'Capacity dipped during the restart and the load shifted to remaining instances.', feedback: 'Recycling one node can help a leak, but restarting under load without adding capacity increases risk.' },
    { id: 'increase_timeout', title: 'Increase request timeout', kind: 'misleading', icon: '◷', description: 'Wait longer for saturated instances to answer.', keywords: ['timeout', 'time out'], verdict: 'incorrect', points: -100, health: -12, errorRate: 7, latency: 2500, cpu: 6, event: 'Requests stayed queued longer and worker CPU remained pinned.', feedback: 'Timeouts do not create compute capacity. They can make queues and user-visible latency worse.' }
  ],
  target: [
    { id: 'fix_health_check', title: 'Fix the target health check', kind: 'recommended', icon: '✓', description: 'Restore the health-check path and validate targets before routing traffic.', keywords: ['health check', 'healthcheck', 'target health', 'fix target'], verdict: 'correct', points: 230, health: 32, errorRate: -27, latency: -4300, event: 'Healthy targets passed validation and traffic shifted away from the bad path.', feedback: 'The load balancer was protecting users from a broken health-check contract. Fixing the probe restored service safely.' },
    { id: 'scale_out', title: 'Add more load balancer targets', kind: 'partial', icon: '＋', description: 'Increase capacity behind the load balancer.', keywords: ['scale', 'add target', 'add instance'], verdict: 'partial', points: 65, health: 7, errorRate: -3, latency: -400, event: 'New targets launched, but the health check still marks them unhealthy.', feedback: 'More targets do not help while the routing signal says every target is unhealthy.' },
    { id: 'restart_alb', title: 'Restart the load balancer', kind: 'risky', icon: '↻', description: 'Recreate the load balancer control plane.', keywords: ['restart load balancer', 'restart alb', 'reboot alb'], verdict: 'risky', points: -80, health: -12, errorRate: 5, latency: 1300, event: 'The control plane recovered briefly, but unhealthy targets remained out of rotation.', feedback: 'The load balancer is doing its job; repair the probe or target response instead of restarting it.' },
    { id: 'increase_timeout', title: 'Increase backend timeout', kind: 'misleading', icon: '◷', description: 'Give unhealthy targets more time to respond.', keywords: ['timeout', 'time out'], verdict: 'incorrect', points: -100, health: -10, errorRate: 6, latency: 2200, event: 'Health checks still failed and user requests waited longer.', feedback: 'A probe that cannot reach the expected endpoint needs a contract fix, not a longer wait.' }
  ],
  dynamo: [
    { id: 'rebalance_keys', title: 'Rebalance partition keys', kind: 'recommended', icon: '⌘', description: 'Spread hot writes across a higher-cardinality key space.', keywords: ['rebalance', 'partition key', 'partition keys', 'shard', 'key design'], verdict: 'correct', points: 230, health: 32, errorRate: -26, latency: -3900, event: 'Write pressure spread across partitions and throttled requests recovered.', feedback: 'The hot partition was a data-distribution problem. Improving key cardinality fixed the pressure at its source.' },
    { id: 'increase_capacity', title: 'Increase table capacity', kind: 'partial', icon: '＋', description: 'Add write capacity while you investigate the hot key.', keywords: ['capacity', 'provisioned', 'wcu', 'throughput'], verdict: 'partial', points: 80, health: 10, errorRate: -7, latency: -900, event: 'Extra capacity helped briefly, but the same partition remained hot.', feedback: 'Capacity can buy time, but a single hot partition can still throttle despite a larger table budget.' },
    { id: 'retry_requests', title: 'Retry throttled writes immediately', kind: 'risky', icon: '↗', description: 'Retry writes without changing the traffic pattern.', keywords: ['retry', 'retries', 'retry writes'], verdict: 'risky', points: -80, health: -11, errorRate: 7, latency: 1800, event: 'Immediate retries increased pressure on the hot partition.', feedback: 'Use exponential backoff and fix distribution; instant retries reinforce the same hotspot.' },
    { id: 'flush_cache', title: 'Flush the application cache', kind: 'misleading', icon: '⌫', description: 'Clear cached entries to refresh reads.', keywords: ['flush cache', 'clear cache', 'cache'], verdict: 'incorrect', points: -100, health: -12, errorRate: 5, latency: 2100, event: 'The cache miss storm added more reads while writes were already throttled.', feedback: 'The incident is write distribution, so flushing cache adds demand without removing the hot key.' }
  ],
  release: [
    { id: 'rollback_release', title: 'Roll back the configuration release', kind: 'recommended', icon: '⟲', description: 'Restore the last known-good environment configuration.', keywords: ['rollback', 'roll back', 'revert', 'previous release'], verdict: 'correct', points: 240, health: 34, errorRate: -29, latency: -4400, cpu: -18, event: 'The known-good configuration is live and error rates are collapsing.', feedback: 'The timing correlation made rollback the safest first move. Preserve evidence, then fix forward deliberately.' },
    { id: 'increase_memory', title: 'Increase service memory', kind: 'partial', icon: '⚡', description: 'Give the service more memory headroom.', keywords: ['memory', 'ram', 'heap'], verdict: 'partial', points: 70, health: 8, errorRate: -4, latency: -500, event: 'Memory pressure eased, but the bad configuration is still producing errors.', feedback: 'Resource tuning reduced one symptom, but the release remains the common factor.' },
    { id: 'restart_database', title: 'Restart the database', kind: 'misleading', icon: '↻', description: 'Restart a dependency to clear application errors.', keywords: ['restart database', 'reboot database', 'restart rds'], verdict: 'incorrect', points: -100, health: -13, errorRate: 6, latency: 2300, event: 'The database restart caused a connection blip while application errors continued.', feedback: 'The dependency was healthy. A restart added impact without addressing the released configuration.' },
    { id: 'increase_timeout', title: 'Increase API timeout', kind: 'misleading', icon: '◷', description: 'Wait longer for the misconfigured service to answer.', keywords: ['timeout', 'time out'], verdict: 'incorrect', points: -100, health: -10, errorRate: 5, latency: 2500, event: 'Requests waited longer against the same broken configuration.', feedback: 'A timeout masks symptoms; it cannot correct a bad release.' }
  ],
  query: [
    { id: 'add_index', title: 'Add the missing query index', kind: 'recommended', icon: '⌕', description: 'Create an index for the production query shape, then verify the plan.', keywords: ['index', 'query index', 'explain plan', 'query plan'], verdict: 'correct', points: 230, health: 31, errorRate: -25, latency: -4100, dbConnections: -18, event: 'The query plan switched to the new index and database queueing cleared.', feedback: 'You fixed the expensive access pattern instead of adding capacity to a slow query.' },
    { id: 'kill_long_query', title: 'Cancel the runaway query', kind: 'partial', icon: '■', description: 'Terminate the current long-running query to buy recovery time.', keywords: ['cancel query', 'kill query', 'long query', 'terminate query'], verdict: 'partial', points: 80, health: 10, errorRate: -8, latency: -1200, dbConnections: -10, event: 'The runaway query was cancelled, but the expensive plan will return with the next request.', feedback: 'This is useful containment, but the query plan still needs a lasting fix.' },
    { id: 'increase_db_capacity', title: 'Scale the database instance', kind: 'partial', icon: '＋', description: 'Add database capacity while investigating query cost.', keywords: ['scale database', 'increase capacity', 'bigger database', 'scale rds'], verdict: 'partial', points: 55, health: 6, errorRate: -3, latency: -700, dbConnections: 8, event: 'The larger instance bought some headroom, but the query remains inefficient.', feedback: 'Capacity can reduce symptoms temporarily; verify the query plan before scaling again.' },
    { id: 'restart_database', title: 'Restart the database', kind: 'risky', icon: '↻', description: 'Restart the database to clear active work.', keywords: ['restart database', 'reboot database', 'restart rds'], verdict: 'risky', points: -80, health: -12, errorRate: 5, latency: 1700, dbConnections: -18, event: 'The restart dropped sessions but caused a short availability gap.', feedback: 'Restarting discards evidence and does not repair the expensive query plan.' }
  ],
  network: [
    { id: 'fix_security_group', title: 'Restore the required security-group rule', kind: 'recommended', icon: '⊞', description: 'Allow the application subnet to reach the dependency port.', keywords: ['security group', 'security-group', 'firewall', 'ingress', 'egress', 'allow port'], verdict: 'correct', points: 230, health: 32, errorRate: -28, latency: -4200, event: 'The dependency path is reachable again and connection failures are collapsing.', feedback: 'You repaired the network path at the policy layer instead of restarting healthy workloads.' },
    { id: 'restart_instances', title: 'Restart the application fleet', kind: 'risky', icon: '↻', description: 'Recycle instances that cannot reach the dependency.', keywords: ['restart', 'reboot', 'instances', 'fleet'], verdict: 'risky', points: -80, health: -12, errorRate: 6, latency: 1700, event: 'New instances launched with the same blocked network path.', feedback: 'A network policy follows the workload; restarting instances cannot fix a denied path.' },
    { id: 'increase_timeout', title: 'Increase connection timeout', kind: 'misleading', icon: '◷', description: 'Wait longer for a blocked connection to succeed.', keywords: ['timeout', 'time out'], verdict: 'incorrect', points: -100, health: -10, errorRate: 5, latency: 2400, event: 'Requests waited longer for a connection that the network still denied.', feedback: 'Timeouts add queueing when the failure is reachability, not latency.' },
    { id: 'scale_out', title: 'Scale out the service', kind: 'partial', icon: '＋', description: 'Add application capacity while investigating the network path.', keywords: ['scale', 'add instances', 'scale out'], verdict: 'partial', points: 45, health: 4, errorRate: -2, latency: -300, event: 'Extra tasks started but could not reach the dependency.', feedback: 'Capacity does not help until the blocked network path is restored.' }
  ]
};

const scenarios = [
  { id: 'db-connection-storm', category: 'database', name: 'Database Connection Storm', code: 'DB-047', severity: 'SEV-2', service: 'Lambda → RDS PostgreSQL', environment: 'serverless', difficulty: 'beginner', summary: 'A traffic burst has exhausted the database connection budget behind a serverless API.', rootCause: 'Lambda functions open independent PostgreSQL connections without effective pooling.', symptoms: ['API 5xx errors climbed from 0.8% to 28%', 'P95 latency is now 6.4 seconds', 'RDS connections are at 97 / 100', 'Lambda concurrency is still rising'], metrics: { errorRate: 28, latency: 6400, dbConnections: 97, cpu: 61, memory: 74, lambdaConcurrency: 83, requestRate: 1840 }, hints: ['Start with the metric that is closest to its hard limit.', 'A serverless burst can create more clients than a small database can accept.', 'The lasting fix is to control connections between Lambda and PostgreSQL.'], architecture: ['Internet', 'CloudFront', 'API Gateway', 'Lambda', 'RDS PostgreSQL'], logs: [['INFO', 'request completed duration=214ms'], ['WARN', 'database connection usage > 85%'], ['ERROR', 'unable to acquire connection'], ['ERROR', 'timeout waiting for database connection'], ['WARN', 'retry attempt=3']], actions: baseActions.database },
  { id: 'lambda-throttle-wave', category: 'lambda', name: 'Throttle Wave', code: 'SRV-219', severity: 'SEV-2', service: 'API Gateway → Lambda → DynamoDB', environment: 'serverless', difficulty: 'intermediate', summary: 'A promotional event pushed a function beyond its concurrency ceiling and retries are multiplying the queue.', rootCause: 'Unbounded fan-out pushed Lambda reserved concurrency past its safe operating level.', symptoms: ['Lambda throttles are at 19%', 'P95 latency is 7.2 seconds', 'Concurrent executions are at 480 / 500', 'Client retries increased 3.4× in five minutes'], metrics: { errorRate: 19, latency: 7200, dbConnections: 42, cpu: 47, memory: 68, lambdaConcurrency: 480, requestRate: 3920 }, hints: ['Look for the metric against a hard service limit.', 'Retries are demand, not capacity.', 'Contain concurrency first, then tune the handler and retry policy.'], architecture: ['Internet', 'CloudFront', 'API Gateway', 'Lambda', 'DynamoDB'], logs: [['INFO', 'campaign traffic started'], ['WARN', 'concurrent executions=480 limit=500'], ['ERROR', 'Rate Exceeded: reserved concurrency'], ['WARN', 'client retry attempt=4'], ['ERROR', 'Task timed out after 30.00 seconds']], actions: baseActions.lambda },
  { id: 'ec2-cpu-saturation', category: 'compute', name: 'CPU Saturation', code: 'CMP-108', severity: 'SEV-1', service: 'ALB → EC2 Auto Scaling', environment: 'compute', difficulty: 'intermediate', summary: 'A new traffic pattern and a recent code path have pinned the fleet, causing a slow and error-prone API.', rootCause: 'A bad release increased CPU cost per request while the Auto Scaling policy lagged behind demand.', symptoms: ['EC2 CPU is pinned at 96%', 'ALB target response time is 8.1 seconds', 'Healthy instances fell to 2 / 6', '5xx errors are concentrated on the new route'], metrics: { errorRate: 23, latency: 8100, dbConnections: 58, cpu: 96, memory: 82, lambdaConcurrency: 0, requestRate: 2460 }, hints: ['Compare the timing of the release with the resource spike.', 'The fleet needs safe capacity while the code change is investigated.', 'Rollback the expensive path or scale capacity before the queue collapses.'], architecture: ['Internet', 'CloudFront', 'Application Load Balancer', 'EC2 Auto Scaling', 'RDS PostgreSQL'], logs: [['INFO', 'release v2026.08.28 completed'], ['WARN', 'worker CPU utilization=96%'], ['ERROR', 'upstream response timeout'], ['WARN', 'healthy targets=2 desired=6'], ['ERROR', 'request exceeded 8s budget']], actions: baseActions.compute },
  { id: 'target-health-check', category: 'target', name: 'The Unhealthy Target Group', code: 'NET-064', severity: 'SEV-2', service: 'ALB → ECS service', environment: 'compute', difficulty: 'expert', summary: 'The load balancer has removed almost every target after a health-check contract changed during deployment.', rootCause: 'The target health check path no longer matches the application route after a release.', symptoms: ['Healthy targets fell from 8 to 1', 'ALB 503 responses are at 31%', 'ECS tasks are running but receive no traffic', 'Target health checks return 404'], metrics: { errorRate: 31, latency: 5900, dbConnections: 63, cpu: 57, memory: 65, lambdaConcurrency: 0, requestRate: 2110 }, hints: ['Running tasks do not mean the load balancer considers them routable.', 'Inspect the target health reason, not just instance CPU.', 'The probe path and the application route disagree.'], architecture: ['Internet', 'CloudFront', 'Application Load Balancer', 'ECS Service', 'RDS PostgreSQL'], logs: [['INFO', 'ecs deployment completed'], ['WARN', 'target health state=unhealthy'], ['ERROR', 'health check path=/healthz status=404'], ['WARN', 'healthy targets=1 desired=8'], ['ERROR', 'elb_status_code=503']], actions: baseActions.target },
  { id: 'dynamodb-hot-partition', category: 'dynamo', name: 'Hot Partition', code: 'DAT-331', severity: 'SEV-2', service: 'API Gateway → Lambda → DynamoDB', environment: 'data', difficulty: 'expert', summary: 'A tenant migration concentrated writes on one partition key and DynamoDB is throttling otherwise healthy requests.', rootCause: 'A low-cardinality partition key concentrated the migration workload on one physical partition.', symptoms: ['Write throttles are at 22%', 'P95 write latency is 4.8 seconds', 'Consumed capacity is uneven across partitions', 'The migration worker is retrying immediately'], metrics: { errorRate: 22, latency: 4800, dbConnections: 38, cpu: 44, memory: 71, lambdaConcurrency: 162, requestRate: 3180 }, hints: ['Capacity is not evenly distributed; look beyond the table total.', 'Immediate retries can make one hot key hotter.', 'Fix the key distribution instead of only buying more throughput.'], architecture: ['Internet', 'API Gateway', 'Lambda Workers', 'DynamoDB', 'S3'], logs: [['INFO', 'tenant migration batch=8841'], ['WARN', 'partition utilization variance=9.8x'], ['ERROR', 'ProvisionedThroughputExceededException'], ['WARN', 'retrying write immediately'], ['ERROR', 'write latency budget exceeded']], actions: baseActions.dynamo },
  { id: 'bad-config-release', category: 'release', name: 'Configuration Drift', code: 'APP-512', severity: 'SEV-1', service: 'CloudFront → API Gateway → ECS', environment: 'application', difficulty: 'beginner', summary: 'A configuration release changed a production dependency endpoint and every request is failing fast.', rootCause: 'The latest configuration release pointed the service at an invalid upstream endpoint.', symptoms: ['API errors jumped from 1% to 34%', 'Upstream connection failures are immediate', 'CPU and memory are normal', 'The spike begins three minutes after release v42'], metrics: { errorRate: 34, latency: 3600, dbConnections: 22, cpu: 39, memory: 52, lambdaConcurrency: 0, requestRate: 1770 }, hints: ['Healthy resource metrics can rule out a capacity incident.', 'Use the timeline to find what changed immediately before the spike.', 'Restore the last known-good configuration, then investigate the bad endpoint.'], architecture: ['Internet', 'CloudFront', 'API Gateway', 'ECS Service', 'External API'], logs: [['INFO', 'configuration release v42 completed'], ['ERROR', 'upstream host not found'], ['ERROR', 'dependency connection refused'], ['WARN', 'circuit breaker opened'], ['ERROR', 'request failed dependency_unavailable']], actions: baseActions.release }
  ,{ id: 'memory-leak', category: 'compute', name: 'The Slow Creep', code: 'CMP-441', severity: 'SEV-2', service: 'ALB → EC2 Auto Scaling', environment: 'compute', difficulty: 'intermediate', summary: 'A memory leak has degraded the oldest workers and the fleet is failing requests during a traffic peak.', rootCause: 'A release introduced a cache that grows without eviction, exhausting worker memory over time.', symptoms: ['Memory on oldest workers is at 97%', 'Healthy targets fell from 6 to 3', 'GC pauses are visible in application logs', 'The issue grows slowly instead of spiking'], metrics: { errorRate: 17, latency: 5200, dbConnections: 52, cpu: 69, memory: 97, lambdaConcurrency: 0, requestRate: 2040 }, hints: ['The shape of the incident matters: a slow climb points to accumulation.', 'Compare worker age with memory usage.', 'Contain the leak by rolling back while keeping a path to replace unhealthy workers.'], architecture: ['Internet', 'Application Load Balancer', 'EC2 Auto Scaling', 'RDS PostgreSQL'], logs: [['INFO', 'release v2026.08.27 completed'], ['WARN', 'heap_used=97% worker_age=41h'], ['WARN', 'full_gc_pause duration=3.2s'], ['ERROR', 'request worker terminated'], ['WARN', 'healthy targets=3 desired=6']], actions: baseActions.compute },
  { id: 'autoscaling-failure', category: 'compute', name: 'Scaling Policy Stalled', code: 'CMP-729', severity: 'SEV-1', service: 'ALB → EC2 Auto Scaling', environment: 'compute', difficulty: 'expert', summary: 'A sudden demand increase hit a fleet whose scaling policy is pointed at a missing metric.', rootCause: 'The Auto Scaling policy stopped receiving its target tracking metric after a monitoring configuration change.', symptoms: ['CPU is sustained above 92%', 'Desired capacity is 12 but only 4 instances run', 'No scale-out activity in the last 15 minutes', 'The ALB queue is growing rapidly'], metrics: { errorRate: 26, latency: 7600, dbConnections: 57, cpu: 94, memory: 77, lambdaConcurrency: 0, requestRate: 2860 }, hints: ['Capacity is below the declared desired state.', 'The absence of a scaling event is itself a signal.', 'Add safe capacity now, then repair the metric path that controls scaling.'], architecture: ['Internet', 'CloudFront', 'Application Load Balancer', 'EC2 Auto Scaling', 'CloudWatch'], logs: [['INFO', 'traffic anomaly detected'], ['WARN', 'desired=12 running=4'], ['ERROR', 'target tracking metric unavailable'], ['WARN', 'scale-out activity count=0'], ['ERROR', 'alb request queue depth=1842']], actions: baseActions.compute },
  { id: 'lambda-timeout', category: 'lambda', name: 'Timeout Cascade', code: 'SRV-804', severity: 'SEV-2', service: 'API Gateway → Lambda → External API', environment: 'serverless', difficulty: 'intermediate', summary: 'A slow external dependency is consuming every Lambda execution until API timeouts cascade through the system.', rootCause: 'The function has no bounded downstream timeout or concurrency guard for a degraded external API.', symptoms: ['Lambda duration is at the 30-second ceiling', 'Concurrent executions are at 461 / 500', 'Downstream calls succeed only 42% of the time', 'Retries begin before the first call finishes'], metrics: { errorRate: 24, latency: 9300, dbConnections: 18, cpu: 54, memory: 72, lambdaConcurrency: 461, requestRate: 2280 }, hints: ['Find the dependency that is taking the full execution window.', 'Long-running invocations consume the concurrency budget.', 'Contain concurrency and bound downstream work before adding retries.'], architecture: ['Internet', 'API Gateway', 'Lambda', 'External API'], logs: [['INFO', 'partner latency p95=18.2s'], ['WARN', 'lambda duration=30.0s'], ['ERROR', 'Task timed out after 30.00 seconds'], ['WARN', 'client retry attempt=2'], ['ERROR', 'Rate Exceeded: reserved concurrency']], actions: baseActions.lambda },
  { id: 'rds-slow-query', category: 'database', name: 'The Query That Would Not Finish', code: 'DB-618', severity: 'SEV-1', service: 'ECS → RDS PostgreSQL', environment: 'data', difficulty: 'expert', summary: 'A query plan changed after a data growth event and now holds database workers far beyond its latency budget.', rootCause: 'A high-volume query is scanning the full orders table because its production index is missing.', symptoms: ['P95 query latency is 11.4 seconds', 'Database CPU is at 93%', 'Active queries are 94 / 100', 'The slow query log points to a sequential scan'], metrics: { errorRate: 21, latency: 11400, dbConnections: 94, cpu: 93, memory: 79, lambdaConcurrency: 0, requestRate: 1390 }, hints: ['Inspect the query plan, not only the database CPU.', 'Connection pressure is a consequence of workers waiting on one query.', 'Repair the access path and verify it with an explain plan.'], architecture: ['Internet', 'Application Load Balancer', 'ECS Service', 'RDS PostgreSQL'], logs: [['INFO', 'orders table rows=84,291,004'], ['WARN', 'query duration=11.4s'], ['ERROR', 'slow query: sequential scan on orders'], ['WARN', 'active_connections=94 max=100'], ['ERROR', 'connection checkout timeout']], actions: baseActions.query },
  { id: 'security-group-block', category: 'network', name: 'The Denied Path', code: 'NET-417', severity: 'SEV-1', service: 'ECS → RDS PostgreSQL', environment: 'compute', difficulty: 'expert', summary: 'A security-group change blocked application traffic to the database while all compute health checks remain green.', rootCause: 'An ingress rule was removed from the database security group during a network change.', symptoms: ['Connection refused errors are at 29%', 'EC2 CPU and memory are normal', 'RDS health checks are green', 'Flow logs show rejected traffic on port 5432'], metrics: { errorRate: 29, latency: 4400, dbConnections: 5, cpu: 43, memory: 61, lambdaConcurrency: 0, requestRate: 1870 }, hints: ['Healthy resources can still be unreachable.', 'Flow logs tell you whether traffic is accepted or rejected.', 'Repair the least-privilege path between the application and database.'], architecture: ['Internet', 'Application Load Balancer', 'ECS Service', 'RDS PostgreSQL', 'VPC Security Group'], logs: [['INFO', 'deployment completed successfully'], ['WARN', 'db connection failures increasing'], ['ERROR', 'flow-log action=REJECT dstport=5432'], ['INFO', 'rds status=available'], ['ERROR', 'connect ECONNREFUSED database']], actions: baseActions.network },
  { id: 'api-error-spike', category: 'release', name: 'The Broken Contract', code: 'APP-883', severity: 'SEV-2', service: 'API Gateway → ECS → DynamoDB', environment: 'application', difficulty: 'intermediate', summary: 'A response-schema change shipped before its clients were updated, turning valid requests into application errors.', rootCause: 'The latest API release changed a required response field without a compatibility guard.', symptoms: ['Client errors jumped to 18%', 'Server CPU and database latency are normal', 'Errors cluster on mobile client version 6.2', 'The release timeline matches the first spike'], metrics: { errorRate: 18, latency: 1900, dbConnections: 31, cpu: 46, memory: 57, lambdaConcurrency: 0, requestRate: 1620 }, hints: ['Normal infrastructure metrics point toward an application contract.', 'Segment errors by client version.', 'Rollback or restore compatibility before attempting resource tuning.'], architecture: ['Internet', 'API Gateway', 'ECS Service', 'DynamoDB'], logs: [['INFO', 'api release v83 completed'], ['WARN', 'client_version=6.2 response_parse_failed'], ['ERROR', 'missing field: account_status'], ['INFO', 'dynamodb latency p95=24ms'], ['ERROR', 'http_status=500 route=/profile']], actions: baseActions.release }
];

const publicScenario = (scenario) => ({
  id: scenario.id, name: scenario.name, code: scenario.code, severity: scenario.severity, service: scenario.service,
  difficulty: scenario.difficulty, environment: scenario.environment, summary: scenario.summary, symptoms: scenario.symptoms, architecture: scenario.architecture,
  logs: scenario.logs, actions: scenario.actions.map(({ id: actionId, title, kind, icon, description }) => ({ id: actionId, title, kind, icon, description }))
});

const metricSnapshot = (metrics) => ({ ...metrics, latency: Math.max(220, metrics.latency), errorRate: clamp(metrics.errorRate, 0.4, 99), dbConnections: clamp(metrics.dbConnections, 4, 100), cpu: clamp(metrics.cpu, 8, 100), memory: clamp(metrics.memory, 12, 100), lambdaConcurrency: Math.max(0, metrics.lambdaConcurrency), requestRate: Math.max(180, metrics.requestRate) });

const scoreFor = (sim) => clamp(sim.score, 0, 1000);
const timelineEntry = (message, tone = 'neutral') => ({ at: now(), message, tone });

export function applyScenarioAction(sim, action) {
  const nextMetrics = metricSnapshot({
    ...sim.metrics,
    errorRate: sim.metrics.errorRate + (action.errorRate || 0),
    latency: sim.metrics.latency + (action.latency || 0),
    dbConnections: sim.metrics.dbConnections + (action.dbConnections || 0),
    cpu: sim.metrics.cpu + (action.cpu || 0),
    memory: sim.metrics.memory + (action.memory || 0),
    lambdaConcurrency: sim.metrics.lambdaConcurrency + (action.lambdaConcurrency || 0)
  });
  const nextHealth = clamp(sim.health + action.health, 0, 100);
  const nextScore = scoreFor({ score: sim.score + action.points });
  const correct = action.verdict === 'correct';
  const resolved = correct && nextHealth >= 80;
  const event = timelineEntry(action.event, resolved ? 'success' : action.verdict === 'incorrect' ? 'critical' : 'warning');
  const actionRecord = { id: id('act'), actionId: action.id, title: action.title, verdict: action.verdict, points: action.points, at: event.at, custom: Boolean(action.custom) };
  const updated = {
    ...sim, health: nextHealth, score: nextScore, metrics: nextMetrics, status: resolved ? 'RESOLVED' : 'ACTIVE',
    actions: [...(sim.actions || []), actionRecord], timeline: [...(sim.timeline || []), event], updatedAt: event.at,
    resolvedAt: resolved ? event.at : sim.resolvedAt
  };
  return { sim: updated, actionRecord, resolved, consequence: { headline: resolved ? 'INCIDENT STABILIZED' : action.verdict === 'correct' ? 'CONTAINMENT WORKING' : action.verdict === 'partial' ? 'PARTIAL IMPROVEMENT' : action.verdict === 'risky' ? 'RISKY MOVE' : 'INCIDENT WORSENING', explanation: action.feedback, event: action.event, scoreDelta: action.points, healthDelta: action.health, metrics: nextMetrics } };
}

export function classifyCustomAction(text, scenario) {
  const normalized = String(text || '').toLowerCase();
  const matched = scenario.actions.find((action) => action.keywords.some((keyword) => normalized.includes(keyword)));
  if (matched) return { ...matched, custom: true };
  return { id: 'unrecognized_action', title: text.trim().slice(0, 90) || 'Unspecified action', kind: 'incorrect', icon: '!', description: 'A responder-provided remediation.', verdict: 'incorrect', points: -100, health: -15, errorRate: 6, latency: 1800, event: 'The proposed change did not address the active failure signal.', feedback: 'The action was not specific enough to connect to the leading symptom. Start from the hard limit or change that triggered the incident.', custom: true };
}

const systemPrompt = `You are the Incident Commander inside OpsArena, a cloud operations training simulator. Be concise, calm, and teach the reasoning without inventing actions or metrics. Never claim a real AWS resource was changed: this is a simulation. Return JSON only when requested.`;

async function askBedrock(prompt, maxTokens = 260) {
  try {
    const result = await bedrock.send(new ConverseCommand({ modelId: bedrockModel, system: [{ text: systemPrompt }], messages: [{ role: 'user', content: [{ text: prompt }] }], inferenceConfig: { maxTokens, temperature: 0.25 } }));
    return result.output?.message?.content?.map((part) => part.text || '').join('').trim() || null;
  } catch (error) {
    console.warn('Bedrock unavailable; using simulation fallback:', error.name || error.message);
    return null;
  }
}

function readableAssistantText(raw) {
  if (!raw) return raw;
  const cleaned = raw.replace(/^```json\s*|\s*```$/g, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (typeof parsed === 'string') return parsed;
    if (parsed && typeof parsed === 'object') return Object.values(parsed).filter((value) => typeof value === 'string').join(' ');
  } catch { /* the model returned ordinary prose */ }
  return raw;
}

function parseModelJson(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '').trim()); } catch { return null; }
}

function generatedScenarioFrom(seed, parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  const text = (value, fallback) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 420) : fallback;
  const list = (value, fallback, limit) => Array.isArray(value) && value.length ? value.filter((item) => typeof item === 'string').map((item) => item.trim().slice(0, 240)).filter(Boolean).slice(0, limit) : fallback;
  const numbers = (value, fallback) => {
    const output = { ...fallback };
    for (const key of Object.keys(fallback)) if (Number.isFinite(Number(value?.[key]))) output[key] = Number(value[key]);
    return metricSnapshot(output);
  };
  const generatedLogs = Array.isArray(parsed.logs) ? parsed.logs.filter((line) => Array.isArray(line) && line.length >= 2).map(([level, message]) => [String(level).toUpperCase().slice(0, 5), String(message).slice(0, 220)]).slice(0, 6) : seed.logs;
  if (!list(parsed.symptoms, null, 4) || !text(parsed.rootCause, '')) return null;
  return {
    ...seed,
    name: text(parsed.name, seed.name), code: `${seed.code}-AI`, summary: text(parsed.summary, seed.summary), rootCause: text(parsed.rootCause, seed.rootCause),
    symptoms: list(parsed.symptoms, seed.symptoms, 4), metrics: numbers(parsed.metrics, seed.metrics), hints: list(parsed.hints, seed.hints, 3),
    architecture: list(parsed.architecture, seed.architecture, 7), logs: generatedLogs.length >= 3 ? generatedLogs : seed.logs, generated: true
  };
}

async function generateScenarioWithAI(seed, difficulty, environment) {
  const raw = await askBedrock(`Create a fresh, technically plausible cloud incident brief for a training simulator. Use this safe playbook as the mechanical basis: ${seed.name} (${seed.category}). Difficulty: ${difficulty}. Environment: ${environment}. Do not describe a real outage or claim real resources changed. Return JSON only with keys name, summary, rootCause, symptoms (4 strings), metrics (errorRate, latency, dbConnections, cpu, memory, lambdaConcurrency, requestRate as numbers), hints (3 strings), architecture (4-7 strings), and logs (3-6 [level,message] pairs). Keep the root cause discoverable from evidence but do not put it in the symptoms.`, 650);
  return generatedScenarioFrom(seed, parseModelJson(raw));
}

function fallbackCommander(question, sim, scenario) {
  const q = question.toLowerCase();
  if (q.includes('hint') || q.includes('where') || q.includes('investigate')) return `Start with the signal closest to a hard limit. In this incident, ${scenario.symptoms[2] || scenario.symptoms[0].toLowerCase()}. Then compare it with the incident timeline before changing anything.`;
  if (q.includes('safe') || q.includes('risk')) return 'Prefer reversible containment that reduces pressure while preserving evidence. Avoid restarting a healthy dependency unless you can name the failure it clears.';
  if (q.includes('root') || q.includes('cause')) return `The leading hypothesis is ${scenario.rootCause.toLowerCase()} Look for the log or metric that can disprove it before remediating.`;
  return `I would correlate the timeline, logs, and the most stressed metric first. The visible symptoms are ${scenario.symptoms.slice(0, 2).join(' and ').toLowerCase()}. What changed just before the first alarm?`;
}

async function generateActionNote(sim, scenario, action, consequence) {
  const prompt = `Evaluate this simulated responder action in 2 short sentences. Return JSON with keys headline, explanation, nextMove.\nIncident: ${scenario.name}\nRoot cause: ${scenario.rootCause}\nAction: ${action.title}\nEngine verdict: ${action.verdict}\nEngine consequence: ${consequence.event}\nCurrent health: ${sim.health}%\nUpdated health: ${consequence.metrics ? clamp(sim.health + consequence.healthDelta, 0, 100) : sim.health}%`;
  const raw = await askBedrock(prompt, 220);
  if (raw) {
    try { return JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '')); } catch { /* use fallback below */ }
  }
  return { headline: consequence.headline, explanation: action.feedback, nextMove: consequence.resolved ? 'Capture the timeline and review the prevention item.' : 'Keep correlating signals before committing the next change.' };
}

function fallbackPostmortem(sim, scenario) {
  const wrong = (sim.actions || []).filter((action) => action.verdict !== 'correct');
  return {
    summary: `${scenario.name} was triggered by ${scenario.rootCause.toLowerCase()}`,
    impact: `Simulated API error rate peaked at ${scenario.metrics.errorRate}% with P95 latency reaching ${(scenario.metrics.latency / 1000).toFixed(1)} seconds.`,
    rootCause: scenario.rootCause,
    resolution: wrong.length ? `After ${wrong.length} detour${wrong.length === 1 ? '' : 's'}, the responder applied a containment change and restored service health to ${sim.health}%.` : `The responder selected a source-level remediation and restored service health to ${sim.health}%.`,
    prevention: scenario.category === 'database' ? 'Use RDS Proxy or a bounded pool, cap Lambda concurrency, and alert on connection headroom.' : scenario.category === 'lambda' ? 'Set reserved concurrency, use exponential backoff, and load-test the downstream dependency.' : scenario.category === 'compute' ? 'Pair release health checks with scaling policies and keep a fast rollback path.' : scenario.category === 'target' ? 'Version health-check contracts and validate the target path in deployment checks.' : scenario.category === 'dynamo' ? 'Design high-cardinality keys, monitor partition skew, and back off throttled writes.' : 'Add configuration validation, dependency smoke tests, and progressive delivery gates.'
  };
}

async function generatePostmortem(sim, scenario) {
  const prompt = `Write a compact engineering post-incident review as JSON with keys summary, impact, rootCause, resolution, prevention. Keep each value to 1-2 sentences.\nScenario: ${scenario.name}\nRoot cause: ${scenario.rootCause}\nPeak metrics: error rate ${scenario.metrics.errorRate}%, latency ${scenario.metrics.latency}ms\nFinal health: ${sim.health}%\nActions: ${(sim.actions || []).map((a) => `${a.title} (${a.verdict})`).join('; ')}`;
  const raw = await askBedrock(prompt, 420);
  if (raw) {
    try {
      const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, ''));
      if (parsed.summary && parsed.rootCause) return parsed;
    } catch { /* use fallback below */ }
  }
  return fallbackPostmortem(sim, scenario);
}

function getScenario(sim) { return sim.generatedScenario || scenarios.find((scenario) => scenario.id === sim.scenarioId) || scenarios[0]; }

function publicSimulation(sim) {
  const scenario = getScenario(sim);
  const { generatedScenario, rootCause, ...safeSimulation } = sim;
  return { ...safeSimulation, scenario: publicScenario(scenario) };
}

function response(statusCode, body, contentType = 'application/json') {
  return { statusCode, headers: { 'content-type': contentType, 'cache-control': contentType === 'text/html; charset=utf-8' ? 'no-cache' : 'no-store' }, body: typeof body === 'string' ? body : JSON.stringify(body) };
}

function parseBody(event) {
  if (!event.body) return {};
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  try { return JSON.parse(raw); } catch { return {}; }
}

async function getSimulation(simulationId) {
  const result = await db.send(new GetCommand({ TableName: tableName, Key: { simulationId } }));
  return result.Item;
}

async function saveSimulation(sim) {
  await db.send(new PutCommand({ TableName: tableName, Item: sim }));
  return sim;
}

async function recordDailyResult(sim) {
  if (!sim.dailyDate || sim.dailyCounted) return;
  const challengeId = `daily#${sim.dailyDate}`;
  const challenge = await getSimulation(challengeId);
  if (!challenge) return;
  const updated = { ...challenge, participants: (challenge.participants || 0) + 1, bestScore: Math.max(challenge.bestScore || 0, sim.score || 0), updatedAt: now() };
  await saveSimulation(updated);
}

const dayKey = () => new Date().toISOString().slice(0, 10);
const stableNumber = (value) => [...String(value)].reduce((total, character) => (total * 31 + character.charCodeAt(0)) % 2147483647, 7);

function publicDailyChallenge(challenge) {
  const scenario = getScenario(challenge);
  return { date: challenge.date, difficulty: challenge.difficulty, environment: challenge.environment, participants: challenge.participants || 0, bestScore: challenge.bestScore || null, scenario: publicScenario(scenario) };
}

async function ensureDailyChallenge() {
  const date = dayKey();
  const simulationId = `daily#${date}`;
  const existing = await getSimulation(simulationId);
  if (existing) return publicDailyChallenge(existing);
  const seed = scenarios[stableNumber(date) % scenarios.length];
  const generated = await generateScenarioWithAI(seed, 'intermediate', seed.environment);
  const scenario = generated || seed;
  const challenge = { simulationId, entityType: 'DAILY', date, scenarioId: seed.id, difficulty: 'intermediate', environment: scenario.environment, participants: 0, bestScore: null, createdAt: now(), updatedAt: now(), ...(scenario.generated ? { generatedScenario: scenario } : {}) };
  await saveSimulation(challenge);
  return publicDailyChallenge(challenge);
}

async function getPlayerProfile(requestedPlayerId) {
  const playerId = String(requestedPlayerId || '').slice(0, 120);
  const result = await db.send(new ScanCommand({ TableName: tableName, FilterExpression: '#player = :player', ExpressionAttributeNames: { '#player': 'playerId' }, ExpressionAttributeValues: { ':player': playerId } }));
  const simulations = (result.Items || []).filter((item) => item.entityType !== 'DAILY');
  const completed = simulations.filter((item) => item.status === 'RESOLVED' || item.status === 'REVIEWED');
  const resolved = simulations.filter((item) => item.status === 'RESOLVED');
  const scores = completed.map((item) => item.score || 0);
  const actions = resolved.flatMap((item) => item.actions || []);
  const achievements = [
    { id: 'first-responder', icon: '🔥', title: 'First Responder', description: 'Complete your first incident.', unlocked: completed.length >= 1 },
    { id: 'root-cause-hunter', icon: '⌕', title: 'Root Cause Hunter', description: 'Resolve an incident without hints.', unlocked: resolved.some((item) => item.hintsUsed === 0) },
    { id: 'rapid-recovery', icon: '⚡', title: 'Rapid Recovery', description: 'Resolve an incident in under five minutes.', unlocked: resolved.some((item) => new Date(item.resolvedAt || item.updatedAt) - new Date(item.startedAt) < 300000) },
    { id: 'zero-mistakes', icon: '◇', title: 'Zero Mistakes', description: 'Resolve an incident without an incorrect or risky action.', unlocked: resolved.some((item) => (item.actions || []).every((action) => action.verdict === 'correct')) },
    { id: 'reliability-engineer', icon: '✦', title: 'Reliability Engineer', description: 'Complete five incidents.', unlocked: completed.length >= 5 }
  ];
  return { playerId, completed: completed.length, resolved: resolved.length, averageScore: scores.length ? Math.round(scores.reduce((total, score) => total + score, 0) / scores.length) : 0, bestScore: scores.length ? Math.max(...scores) : 0, successRate: simulations.length ? Math.round((resolved.length / simulations.length) * 100) : 0, actionsTaken: actions.length, achievements, recent: completed.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).slice(0, 8).map((item) => ({ simulationId: item.simulationId, scenario: item.scenarioName || scenarios.find((scenario) => scenario.id === item.scenarioId)?.name || 'Incident', score: item.score || 0, status: item.status, difficulty: item.difficulty, at: item.updatedAt })) };
}

async function createSimulation(input) {
  const dailyChallenge = input.dailyDate ? await getSimulation(`daily#${String(input.dailyDate).slice(0, 10)}`) : null;
  const difficulty = dailyChallenge?.difficulty || (['beginner', 'intermediate', 'expert'].includes(input.difficulty) ? input.difficulty : 'intermediate');
  const environmentScenarios = dailyChallenge ? [] : (input.environment ? scenarios.filter((scenario) => scenario.environment === input.environment) : scenarios);
  const difficultyScenarios = environmentScenarios.filter((scenario) => scenario.difficulty === difficulty);
  const available = difficultyScenarios.length ? difficultyScenarios : environmentScenarios;
  const seedScenario = dailyChallenge ? getScenario(dailyChallenge) : available[Math.floor(Math.random() * available.length)] || scenarios[0];
  const scenario = dailyChallenge ? seedScenario : await generateScenarioWithAI(seedScenario, difficulty, seedScenario.environment) || seedScenario;
  const startedAt = now();
  const sim = { simulationId: id('sim'), playerId: String(input.playerId || id('player')), scenarioId: dailyChallenge?.scenarioId || seedScenario.id, scenarioName: scenario.name, difficulty, environment: scenario.environment, status: 'ACTIVE', health: 58, score: 1000, metrics: metricSnapshot(scenario.metrics), actions: [], hintsUsed: 0, inspected: [], timeline: [timelineEntry('Incident declared. The responder console is live.', 'critical'), timelineEntry(scenario.symptoms[0], 'warning')], startedAt, updatedAt: startedAt, ai: { provider: scenario.generated ? 'Amazon Bedrock' : 'simulation-engine', model: bedrockModel, fallbackReady: true }, ...(dailyChallenge ? { dailyDate: dailyChallenge.date } : {}), ...(scenario.generated ? { generatedScenario: scenario } : {}) };
  await saveSimulation(sim);
  return publicSimulation(sim);
}

async function getLeaderboard() {
  const result = await db.send(new ScanCommand({ TableName: tableName, ProjectionExpression: 'simulationId, playerId, score, #status, difficulty, scenarioId, scenarioName, startedAt', ExpressionAttributeNames: { '#status': 'status' } }));
  return (result.Items || []).filter((item) => item.status === 'RESOLVED').sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 10).map((item, index) => ({ rank: index + 1, score: item.score, difficulty: item.difficulty, scenario: item.scenarioName || scenarios.find((scenario) => scenario.id === item.scenarioId)?.name || 'Incident', player: item.playerId?.slice(-6) || 'responder' }));
}

async function route(event) {
  const path = event.rawPath || event.path || '/';
  const method = event.requestContext?.http?.method || event.httpMethod || 'GET';
  if (method === 'OPTIONS') return response(204, '');
  if (method === 'GET' && path === '/') return response(200, indexHtml, 'text/html; charset=utf-8');
  if (method === 'GET' && path === '/app.css') return response(200, appCss, 'text/css; charset=utf-8');
  if (method === 'GET' && path === '/app.js') return response(200, appJs, 'application/javascript; charset=utf-8');
  if (method === 'GET' && path === '/api/health') return response(200, { ok: true, service: 'OpsArena', region });
  if (method === 'POST' && path === '/api/simulations') return response(201, await createSimulation(parseBody(event)));
  if (method === 'GET' && path === '/api/daily') return response(200, await ensureDailyChallenge());
  if (method === 'GET' && path === '/api/leaderboard') return response(200, { leaderboard: await getLeaderboard() });
  const profileMatch = path.match(/^\/api\/profile\/([^/]+)$/);
  if (method === 'GET' && profileMatch) return response(200, await getPlayerProfile(decodeURIComponent(profileMatch[1])));
  const match = path.match(/^\/api\/simulations\/([^/]+)(?:\/(action|hint|ask|inspect|finish|postmortem))?$/);
  if (!match) return response(404, { error: 'Route not found' });
  const simulationId = match[1];
  const operation = match[2];
  const sim = await getSimulation(simulationId);
  if (!sim) return response(404, { error: 'Simulation not found' });
  const scenario = getScenario(sim);
  if (method === 'GET' && !operation) return response(200, publicSimulation(sim));
  if (method !== 'POST') return response(405, { error: 'Method not allowed' });
  if (operation === 'action') {
    if (sim.status === 'RESOLVED') return response(409, { error: 'Incident already resolved', simulation: publicSimulation(sim) });
    const input = parseBody(event);
    const action = input.actionId ? scenario.actions.find((candidate) => candidate.id === input.actionId) : classifyCustomAction(input.customAction, scenario);
    if (!action) return response(400, { error: 'Choose an action or describe your remediation.' });
    const result = applyScenarioAction(sim, action);
    await saveSimulation(result.sim);
    const note = await generateActionNote(sim, scenario, action, result.consequence);
    return response(200, { simulation: publicSimulation(result.sim), evaluation: { ...result.consequence, ...note, provider: note.headline === result.consequence.headline ? 'simulation-engine' : 'Amazon Bedrock' } });
  }
  if (operation === 'hint') {
    const nextHint = scenario.hints[sim.hintsUsed];
    if (!nextHint) return response(200, { hint: 'You have used every hint. Trust the strongest signal and make a reversible change.', hintsUsed: sim.hintsUsed, score: sim.score });
    const updated = { ...sim, hintsUsed: sim.hintsUsed + 1, score: scoreFor({ score: sim.score - 25 }), timeline: [...sim.timeline, timelineEntry(`Hint ${sim.hintsUsed + 1} requested (-25 points).`, 'warning')], updatedAt: now() };
    await saveSimulation(updated);
    return response(200, { hint: nextHint, hintsUsed: updated.hintsUsed, score: updated.score, simulation: publicSimulation(updated) });
  }
  if (operation === 'inspect') {
    const section = String(parseBody(event).section || 'overview');
    const allowedSections = ['overview', 'metrics', 'logs', 'architecture', 'actions'];
    if (!allowedSections.includes(section)) return response(400, { error: 'Unknown investigation section.' });
    if (sim.inspected?.includes(section)) return response(200, { simulation: publicSimulation(sim), points: 0 });
    const updated = { ...sim, inspected: [...(sim.inspected || []), section], score: scoreFor({ score: sim.score + 50 }), timeline: [...sim.timeline, timelineEntry(`Investigation panel opened: ${section}.`, 'neutral')], updatedAt: now() };
    await saveSimulation(updated);
    return response(200, { simulation: publicSimulation(updated), points: 50 });
  }
  if (operation === 'ask') {
    const question = String(parseBody(event).question || '').trim();
    if (!question) return response(400, { error: 'Ask a question first.' });
    const raw = await askBedrock(`Incident: ${scenario.name}\nSymptoms: ${scenario.symptoms.join('; ')}\nCurrent metrics: ${JSON.stringify(sim.metrics)}\nQuestion: ${question}\nGive a helpful answer in 3 sentences or fewer without naming the root cause directly unless the responder has enough evidence.`);
    return response(200, { answer: raw ? readableAssistantText(raw) : fallbackCommander(question, sim, scenario), provider: raw ? 'Amazon Bedrock' : 'simulation-engine' });
  }
  if (operation === 'finish' || operation === 'postmortem') {
    const postmortem = await generatePostmortem(sim, scenario);
    const updated = { ...sim, status: sim.status === 'RESOLVED' ? 'RESOLVED' : 'REVIEWED', postmortem, finishedAt: now(), updatedAt: now(), dailyCounted: sim.dailyDate ? true : sim.dailyCounted };
    await saveSimulation(updated);
    await recordDailyResult(updated);
    return response(200, { simulation: publicSimulation(updated), postmortem, provider: postmortem.summary?.includes('triggered by') ? 'simulation-engine' : 'Amazon Bedrock' });
  }
  return response(404, { error: 'Operation not found' });
}

export async function handler(event) {
  try {
    if (event?.source === 'opsarena.scheduler') return response(200, await ensureDailyChallenge());
    return await route(event);
  } catch (error) {
    console.error(error);
    return response(500, { error: 'OpsArena hit an unexpected error.', detail: process.env.NODE_ENV === 'development' ? error.message : undefined });
  }
}

export { scenarios };
