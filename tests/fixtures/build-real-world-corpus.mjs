/**
 * One-shot generator for tests/fixtures/real-world-corpus.json.
 * The committed JSON is the source of truth; this script documents how it was built.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const memories = [
  // 1. Linear Algebra & Applied Math
  mem("svd", "Singular Value Decomposition", "linear_algebra", "concept",
    "SVD factors a matrix into orthogonal singular vectors and a diagonal of singular values. It is the workhorse low-rank approximation for noisy matrices, recommender systems, and spectral compression. Truncating small singular values is a controlled decay of unused directions."),
  mem("eigenvalues", "Eigenvalues and Eigenvectors", "linear_algebra", "concept",
    "An eigenvector of a square matrix keeps its direction under the linear map; the eigenvalue is the stretch factor. Spectral radius, stability of dynamical systems, and PageRank all reduce to this eigen-equation. Repeated eigenvalues create a defective matrix that needs a Jordan form."),
  mem("orthogonal_projections", "Orthogonal Projections", "linear_algebra", "concept",
    "An orthogonal projection drops a vector onto a subspace and leaves a residual perpendicular to that subspace. Least squares, Gram-Schmidt, and Kalman updates all hide an orthogonal projection. The projection matrix is symmetric and idempotent."),
  mem("pca", "Principal Component Analysis", "linear_algebra", "concept",
    "PCA rotates a data matrix onto orthogonal axes ordered by variance. It is SVD of the centered matrix and a denoising model when later components are discarded. Practitioners watch explained-variance decay to choose the retained rank."),
  mem("matrix_conditioning", "Matrix Conditioning", "linear_algebra", "concept",
    "The condition number of a matrix measures how input noise is amplified by inversion. Ill-conditioned systems make least-squares and neural-network Hessians unstable. Preconditioning and regularization shrink that sensitivity."),
  mem("spectral_graph_theory", "Spectral Graph Theory", "linear_algebra", "concept",
    "Spectral graph theory reads a network through the eigenvalues of its Laplacian matrix. The second eigenvalue, the algebraic connectivity, predicts how quickly a signal or rumor mixes. Community cuts appear as near-zero eigenvalues."),

  // 2. Stochastic Processes & Physics
  mem("hawkes_process", "Hawkes Process", "stochastic_processes", "concept",
    "A Hawkes process is a self-exciting point process: each event raises the future intensity, then that excitation decays through an exponential kernel. Branching-ratio near 1 produces cascade risk. Traders and seismologists both fit Hawkes models to clustered arrivals."),
  mem("brownian_motion", "Brownian Motion", "stochastic_processes", "concept",
    "Brownian motion is a continuous martingale with independent Gaussian increments. It is the scaling limit of random walks and the noise term in Black-Scholes and Kalman process models. Quadratic variation grows linearly with time."),
  mem("kalman_filter", "Kalman Filter", "stochastic_processes", "concept",
    "The Kalman filter is a recursive Bayesian estimator for a linear dynamical system with Gaussian noise. Predict and update steps fuse a process model with a noisy measurement. The gain is an orthogonal projection in innovation space."),
  mem("ising_model", "Ising Model", "physics", "concept",
    "The Ising model places binary spins on a lattice with neighbor couplings. At a critical temperature the system hits a phase transition and a tipping point: correlation length diverges and domains flip together. Simulated annealing borrows this energy landscape."),
  mem("shannon_entropy", "Shannon Entropy", "stochastic_processes", "concept",
    "Shannon entropy measures the average surprise of a discrete signal. Cross-entropy trains classifiers; mutual information scores a channel. A peaked distribution has low entropy; a flat noise floor has high entropy."),
  mem("simulated_annealing", "Simulated Annealing", "stochastic_processes", "concept",
    "Simulated annealing searches a rugged objective by accepting worse moves with a temperature-controlled probability. Cooling too fast freezes the search in a local well. The schedule is a deliberate decay of exploration."),
  mem("pid_control", "PID Control Theory", "stochastic_processes", "concept",
    "A PID controller mixes proportional, integral, and derivative terms to drive a plant toward a setpoint. Integral windup and derivative noise are classic failure modes. The same feedback idea appears in fly-by-wire and datacenter autoscaling."),

  // 3. Quantitative Finance
  mem("limit_order_book", "Limit Order Book Microstructure", "algorithmic_trading", "concept",
    "A limit order book is a two-sided queue of bids and asks. Queue position, cancel/replace traffic, and hidden liquidity shape the short-term price signal. Microstructure noise is not the same as fundamental news."),
  mem("order_flow_clustering", "Order-Flow Clustering and Flash Crashes", "algorithmic_trading", "concept",
    "Order-flow clustering happens when aggressive market orders arrive in self-exciting bursts. A flash crash is the extreme cascade: liquidity vanishes, stops fire, and the book gaps. Hawkes-style intensity is a natural model of this clustering."),
  mem("statistical_arbitrage", "Statistical Arbitrage and Cointegration", "algorithmic_trading", "concept",
    "Statistical arbitrage trades mean-reverting spreads between cointegrated assets. The residual is a stationary signal; a broken cointegration relationship is a regime change, not a free lunch. Transaction costs decide whether the edge survives."),
  mem("kelly_criterion", "Kelly Criterion Position Sizing", "algorithmic_trading", "concept",
    "The Kelly criterion sizes a bet to maximize long-run log wealth given edge and odds. Full Kelly is volatile; fractional Kelly trades growth for drawdown control. Overestimating edge is more dangerous than the formula itself."),
  mem("volatility_regime", "Volatility Regime Switching", "algorithmic_trading", "concept",
    "Volatility regime switching models markets as alternating quiet and turbulent states. A critical threshold in realized variance or credit spreads marks the tipping point into the high-vol regime. Risk limits that ignore the switch fail in the cascade."),
  mem("backtest_overfitting", "Backtest Overfitting and Look-Ahead Bias", "algorithmic_trading", "concept",
    "Backtest overfitting fits a strategy to historical noise. Look-ahead bias leaks future information into the signal. Walk-forward tests, purged cross-validation, and hard risk gates are the layered defense against a pretty but false equity curve."),
  mem("liquidity_cascades", "Liquidity Cascades", "algorithmic_trading", "concept",
    "A liquidity cascade starts when one forced seller consumes the book and triggers the next margin call. The network of leveraged funds becomes a contagion graph. Depth that looked ample in the quiet regime evaporates."),
  mem("delta_neutral_hedging", "Delta-Neutral Hedging", "algorithmic_trading", "concept",
    "Delta-neutral hedging offsets an option's directional exposure with the underlying so the book is locally flat. The hedge is an opposing wave that cancels first-order price moves, leaving gamma and vega. Discrete rebalancing leaks P&L."),

  // 4. Deep nets & LLMs
  mem("backpropagation", "Backpropagation and Vanishing Gradients", "llm", "concept",
    "Backpropagation applies the chain rule through a computational graph. In deep or recurrent networks the gradient signal can vanish or explode as it travels backward. Residual connections and careful initialization keep the signal alive."),
  mem("transformer_attention", "Transformer Self-Attention", "llm", "concept",
    "Self-attention lets every token read every other token through query-key-value projections. The attention matrix is a learned, content-based routing network. Quadratic cost in sequence length is why KV cache and compression matter at serving time."),
  mem("lora", "Low-Rank Adaptation LoRA", "llm", "concept",
    "LoRA freezes a pretrained weight matrix and learns a low-rank update, typically two skinny matrices whose product is the delta. It is SVD-style compression applied to fine-tuning: most of the task signal lives in a small subspace."),
  mem("kv_cache", "KV Cache Compression", "llm", "concept",
    "The KV cache stores attention keys and values so decoding does not recompute the prefix. Compression, eviction, and quantization shrink that memory. Upfront preparation of the cache is what keeps token latency low, analogous to staging ingredients before service."),
  mem("mixture_of_experts", "Mixture of Experts", "llm", "concept",
    "A mixture-of-experts model routes each token to a sparse subset of expert networks. The router is a policy over specialists; load-balancing losses stop one expert from absorbing the whole signal. Capacity grows without a matching compute bill."),
  mem("rlhf", "Reinforcement Learning from Human Feedback", "llm", "concept",
    "RLHF trains a reward model from human preference pairs, then optimizes the policy against that reward. Reward hacking and Goodhart effects appear when the proxy diverges from real user value. KL penalties keep the policy near the base model."),
  mem("hallucination_calibration", "Hallucination and Calibration", "llm", "concept",
    "Hallucination is fluent text that is not grounded in evidence. Calibration asks whether a model's stated confidence matches empirical accuracy. Retrieval, refusal policies, and verifier models are layered defenses, not a single cure."),
  mem("rag", "Retrieval-Augmented Generation", "llm", "concept",
    "RAG retrieves documents, then conditions generation on that evidence. Retrieval quality, chunking, and citation policy decide whether the model stays grounded. Vector similarity over embeddings is the usual first-stage ranker."),

  // 5. Cloud security & data governance
  mem("azure_security_policy", "Azure Security Policy", "cloud_security", "concept",
    "Azure Security Policy expresses deny-by-default guardrails as policy-as-code. Assignments evaluate continuously and can trigger automated remediation when a resource drifts. The same declarative shape is what data platforms want for PII controls."),
  mem("zero_trust", "Zero-Trust Networking", "cloud_security", "concept",
    "Zero-trust networking never treats a packet as safe because it arrived on the LAN. Every request is authenticated, authorized, and scored. The network keeps an anomaly memory: previously unseen device posture is challenged, not grandfathered."),
  mem("least_privilege_iam", "Least-Privilege IAM", "cloud_security", "concept",
    "Least-privilege IAM grants only the actions a principal needs, for only as long as it needs them. Standing admin roles are a latent cascade risk. Just-in-time elevation and access reviews keep the policy honest."),
  mem("data_governance", "Data Governance Guardrails", "data_governance", "concept",
    "Data governance guardrails enforce who may read PII, which pipelines may join restricted tables, and how long raw extracts live. A deny-by-default policy on the lakehouse stops a convenient notebook from becoming a leak."),
  mem("pii_masking", "Column-Level PII Masking", "data_governance", "concept",
    "Column-level PII masking hides emails, government ids, and free-text notes unless the caller holds a break-glass role. Masking at read time is safer than hoping every downstream job remembered to drop the column."),
  mem("data_lineage", "Data Lineage Audits", "data_governance", "concept",
    "Data lineage audits record which job read which table and which dashboard consumed the output. When a policy changes, lineage tells you the blast radius. Without lineage, a PII incident becomes archaeology."),

  // 6. Biology, neuroscience, medicine
  mem("immune_memory", "Adaptive Immune Memory", "biology", "concept",
    "Adaptive immune memory stores a record of past antigens in T-cells and antibodies. On re-exposure the recall response is faster and stronger. The system must still ignore self, which is why anomaly detection without a self-model becomes autoimmunity."),
  mem("hebbian_learning", "Hebbian Learning and Synaptic Pruning", "biology", "concept",
    "Hebbian learning strengthens synapses that fire together. Synaptic pruning later removes weak connections so the network stays sparse. Visit and co-activation counts are the biological analogue of memory strength."),
  mem("ant_colony", "Ant Colony Stigmergy", "biology", "concept",
    "Ant colony stigmergy coordinates without a planner: successful foragers deposit pheromone, later ants follow the stronger trail, and unused trails decay. The same decentralized trail reinforcement appears when resting orders cluster on a popular price."),
  mem("sir_contagion", "Epidemiology SIR and R0 Contagion Cascades", "biology", "concept",
    "The SIR model tracks susceptible, infected, and recovered populations. R0 is the expected secondary cases from one infection; above 1 the outbreak becomes a contagion cascade. Self-exciting arrival of cases is the epidemic twin of a Hawkes burst."),
  mem("circadian_rhythms", "Circadian Rhythms", "biology", "concept",
    "Circadian rhythms are endogenous ~24-hour oscillators entrained by light. They gate hormone release, sleep pressure, and immune tone. A shifted schedule is a phase error, not a failure of willpower."),
  mem("antibiotic_resistance", "Antibiotic Resistance", "biology", "concept",
    "Antibiotic resistance spreads when selection kills susceptible bacteria and leaves resistant mutants. Horizontal gene transfer moves the trait across a microbial network. Incomplete courses accelerate the cascade."),

  // 7. Distributed systems & databases
  mem("write_ahead_logging", "Write-Ahead Logging", "distributed_systems", "concept",
    "Write-ahead logging appends a durable record of a change before the page is updated in place. After a crash the log is replayed. WAL is the memory of the database: without it, a torn write is unrecoverable."),
  mem("raft_consensus", "Raft Consensus", "distributed_systems", "concept",
    "Raft elects a leader and replicates a log so a majority can survive node loss. Terms, votes, and commit indexes keep the cluster from split-brain. Consensus is about agreement, not about culinary chemistry."),
  mem("btree_lsm", "B-Tree and LSM-Tree Indexing", "distributed_systems", "concept",
    "B-trees keep sorted keys in balanced pages for read-heavy workloads. LSM-trees buffer writes in memory and compact sorted runs later. Index choice is a latency-versus-write-amplification policy."),
  mem("circuit_breakers", "Backpressure and Circuit Breakers", "distributed_systems", "concept",
    "Backpressure slows producers when a queue fills. A circuit breaker trips after repeated downstream failures and later probes for recovery. Together they are a layered failure defense: one hole in the cheese should not empty the thread pool."),
  mem("eventual_consistency", "Eventual Consistency", "distributed_systems", "concept",
    "Eventual consistency lets replicas diverge briefly and converge after anti-entropy. Readers must tolerate stale signals. The model favors availability when a network partition hits."),
  mem("bloom_filters", "Bloom Filters", "distributed_systems", "concept",
    "A Bloom filter is a compact probabilistic set: false positives are possible, false negatives are not. LSM-trees use them to skip disk runs. The bit matrix is a space-time trade, not a source of truth."),

  // 8. Behavioral economics & game theory
  mem("prospect_theory", "Prospect Theory", "game_theory", "concept",
    "Prospect theory says people evaluate outcomes relative to a reference point and weigh losses more than equal gains. Loss aversion warps position sizing and insurance demand. The value function is steepest on the loss side."),
  mem("prisoners_dilemma", "Iterated Prisoner's Dilemma and Tit-for-Tat", "game_theory", "concept",
    "In the iterated prisoner's dilemma, Tit-for-Tat cooperates first, then copies the opponent's last move. It is nice, retaliatory, and forgiving. Endless defection is stable in the one-shot game and disastrous in the repeated one."),
  mem("vickrey_auctions", "Vickrey Auctions and Mechanism Design", "game_theory", "concept",
    "A Vickrey auction awards the item to the highest bidder at the second price, making truthful bidding a dominant strategy. Mechanism design asks which rules make private information line up with the social goal."),
  mem("goodharts_law", "Goodhart's Law", "game_theory", "concept",
    "Goodhart's law: when a measure becomes a target, it ceases to be a good measure. RLHF reward models, school test scores, and trading Sharpe ratios all decay once agents optimize the proxy."),
  mem("schelling_points", "Schelling Focal Points", "game_theory", "concept",
    "Schelling focal points are solutions people coordinate on without talking, because they are salient. Round-number prices, default contract terms, and meeting under the station clock are focal. Salience beats uniqueness."),
  mem("tragedy_commons", "Tragedy of the Commons", "game_theory", "concept",
    "The tragedy of the commons appears when each agent captures the benefit of extraction and shares the cost of depletion. Unpriced order-flow toxicity and open-access fisheries share this payoff matrix."),

  // 9. Aviation, military, safety
  mem("swiss_cheese", "Swiss Cheese Model of Accidents", "aviation_safety", "concept",
    "The Swiss cheese model treats each defense as a slice with holes. An accident happens when holes line up across layers. Adding another independent slice — a checklist, a breaker, a risk gate — shrinks the chance of a through-path."),
  mem("preflight_checklists", "Pre-Flight Checklists", "aviation_safety", "concept",
    "Pre-flight checklists force a deny-by-default ritual: the aircraft does not move until every critical item is confirmed. The list is policy-as-code for humans. Skipped items are how latent holes line up."),
  mem("aviation_hud", "Aviation Heads-Up Displays", "aviation_safety", "concept",
    "An aviation heads-up display projects airspeed, horizon, and flight-path onto the windscreen so the pilot keeps eyes outside. The overlay is contextual and hands-busy. Consumer smart glasses borrow this HUD idea."),
  mem("ooda_loop", "OODA Loop", "aviation_safety", "concept",
    "The OODA loop cycles observe, orient, decide, act. Tempo matters: a shorter loop lets a pilot or trader operate inside the opponent's decision cycle. Stale orientation is worse than a slow actuator."),
  mem("fly_by_wire", "Fly-by-Wire Redundancy", "aviation_safety", "concept",
    "Fly-by-wire replaces cables with redundant flight computers and voting. Dissimilar redundancy stops a single software fault from becoming a cascade. The control law is a fast PID around the airframe."),

  // 10. Consumer hardware
  mem("pocket_calculator", "Pocket Calculator", "consumer_electronics", "concept",
    "A pocket calculator put arithmetic in a shirt pocket: low power, instant-on, single-purpose silicon. It taught the industry that a useful computer could be cheap, portable, and always with you."),
  mem("handheld_games", "Handheld Games", "gaming", "concept",
    "Handheld games, including the Nintendo Game Boy, asked for a battery-sipping screen, a directional pad, and titles that fit in a pocket. The constraint was not polygon count; it was play sessions on a commute."),
  mem("mobile_phone", "Mobile Phone", "telecom", "concept",
    "A mobile phone is a pocket radio identity on a cellular network. Before the 2007 iPhone it was mostly calls, texts, and a cramped WAP browser. The radio was ready; the interaction model was not."),
  mem("multi_touch", "Multi-Touch Screen", "hci_hardware", "concept",
    "A multi-touch screen tracks several fingers at once and maps them to direct manipulation: pinch, drag, rotate. The glass becomes the interface. No stylus required."),
  mem("mobile_internet", "Mobile Internet", "web", "concept",
    "Mobile internet put a real browser and always-on packet data in a handset. Pages designed for a desktop mouse had to survive a thumb and a flaky radio."),
  mem("eyewear", "Eyewear", "optics", "concept",
    "Eyewear is a worn optical frame that sits in the wearer's line of sight all day. Smart glasses that want to be ambient have to respect weight, social acceptability, and prescription lenses."),
  mem("voice_ai", "Voice AI", "ai", "concept",
    "Voice AI turns speech into intents and spoken replies. On a wearable it is the hands-free input channel when a touchscreen would be rude or unsafe."),
  mem("eink_displays", "E-Ink Displays", "hardware", "concept",
    "E-Ink displays hold an image with almost no power and read like paper in sunlight. Refresh is slow; video is a poor fit. They win when the page is the product."),
  mem("noise_canceling", "Noise-Canceling Headphones", "hardware", "concept",
    "Noise-canceling headphones measure ambient sound and emit an opposing wave that cancels it by destructive interference. The same cancellation idea appears when a hedge offsets a delta."),

  // 11. Urban, manufacturing, logistics
  mem("toyota_kanban", "Toyota Kanban and Pull Systems", "operations", "concept",
    "Toyota Kanban is a pull system: downstream demand authorizes upstream production. Inventory is a signal, not a comfort blanket. Overproduction is treated as waste."),
  mem("braess_paradox", "Braess's Paradox", "urban_planning", "concept",
    "Braess's paradox shows that adding a road can slow everyone when drivers selfishly reroute. Network equilibrium is not the same as social optimum. More capacity is not automatically less delay."),
  mem("shipping_containers", "Intermodal Shipping Containers", "logistics", "concept",
    "The intermodal shipping container standardized the box so ships, trains, and trucks could hand off cargo without unpacking. The interface mattered more than any single vehicle."),
  mem("termite_mounds", "Termite Mound Passive Cooling", "biomimicry", "concept",
    "Termite mounds use porous walls and diurnal temperature swings to drive passive airflow. Architects copy the stack effect instead of adding more compressors."),

  // 12. Culinary, music, everyday
  mem("maillard_reaction", "Maillard Reaction", "culinary", "concept",
    "The Maillard reaction is the browning chemistry between amino acids and reducing sugars under dry heat. It builds the crust on bread and the sear on steak. It is not a consensus protocol."),
  mem("sourdough", "Sourdough Fermentation Cultures", "culinary", "concept",
    "Sourdough fermentation cultures are a stable community of wild yeast and lactic bacteria. Feeding schedule, temperature, and flour ash decide whether the starter stays lively or collapses."),
  mem("counterpoint", "Musical Counterpoint and Polyphony", "music", "concept",
    "Counterpoint writes independent melodic lines that still obey harmonic rules when heard together. Polyphony is several voices sharing one texture without collapsing into a single tune."),
  mem("mise_en_place", "Mise en Place", "culinary", "concept",
    "Mise en place is kitchen workflow staging: every ingredient is prepped and placed before service. The upfront prep cuts latency when tickets arrive, the same way a warmed cache cuts token delay."),

  // Shared mechanisms
  mech("self_exciting_cascade", "Self-Exciting Cascade",
    "A self-exciting cascade raises future event intensity after each arrival, then lets that excitation decay. Hawkes processes, clustered order flow, and epidemic R0 all instantiate this mechanism."),
  mech("low_rank_compression", "Low-Rank Compression",
    "Low-rank compression keeps the dominant subspace of a matrix and discards the tail. SVD truncation and LoRA adapters are the same mechanism in linear algebra and LLM fine-tuning."),
  mech("policy_as_code_guardrail", "Policy-as-Code Guardrail",
    "A policy-as-code guardrail is deny-by-default, continuously evaluated, and able to remediate drift. Azure security policy, data-governance rules, and pre-flight checklists share this mechanism."),
  mech("anomaly_memory_defense", "Anomaly Memory Defense",
    "Anomaly memory defense stores past threats and challenges anything that does not match the self model. Adaptive immune memory and zero-trust networking both refuse to trust by default."),
  mech("decentralized_trail_reinforcement", "Decentralized Trail Reinforcement",
    "Decentralized trail reinforcement strengthens a path when it succeeds and lets unused paths decay. Ant pheromone trails and resting liquidity on a limit order book both follow this mechanism."),
  mech("layered_failure_defense", "Layered Failure Defense",
    "Layered failure defense stacks independent barriers so one hole does not become an accident. Swiss cheese slices, circuit breakers, and backtest risk gates are instances of this mechanism."),
  mech("opposing_wave_cancellation", "Opposing Wave Cancellation",
    "Opposing wave cancellation subtracts a matched opposite signal. Noise-canceling headphones and delta-neutral hedges both cancel a first-order disturbance and leave a residual."),
  mech("critical_threshold_tipping_point", "Critical Threshold Tipping Point",
    "A critical threshold tipping point is a parameter value where the system changes regime. Ising phase transitions and volatility regime switches both flip when the control parameter crosses that point."),
  mech("upfront_prep_latency_reduction", "Upfront Prep Latency Reduction",
    "Upfront prep latency reduction does expensive staging before the request arrives. Mise en place and KV cache compression both spend work early so the hot path stays short."),
  mech("low_power_portable_lcd", "Low-Power Portable LCD",
    "A low-power portable LCD made pocket calculators and the Game Boy viable: readable, cheap, and kind to batteries."),
  mech("direct_manipulation_pocket_computer", "Direct-Manipulation Pocket Computer",
    "A direct-manipulation pocket computer lets fingers drive the interface of a phone that also runs the mobile web. The 2007 iPhone is the canonical mashup."),
  mech("hands_free_contextual_overlay", "Hands-Free Contextual Overlay",
    "A hands-free contextual overlay puts glanceable information in the wearer's view and accepts voice. Smart glasses inherit this from aviation HUDs."),

  // Preferences — v1/v2/v3 chain is applied by the loader via supersedes_id
  pref("kim_theme_v1", "Kim editor theme v1", "user:kim",
    "Kim prefers a light editor theme with a compact sidebar and 13px type. Preference version v1."),
  pref("kim_theme_v2", "Kim editor theme v2", "user:kim",
    "Kim prefers a dim editor theme with a compact sidebar and 14px type. Preference version v2 supersedes v1."),
  pref("kim_theme_v3", "Kim editor theme v3", "user:kim",
    "Kim prefers a dark editor theme with a wide sidebar and 15px type. Preference version v3 is the current choice."),
  pref("quant_briefing", "Quant agent briefing style", "agent:quant",
    "The quant agent prefers terse numeric briefings, explicit units, and no marketing language."),
  pref("pocketbrain_storage", "PocketBrain storage preference", "project:pocketbrain",
    "Project pocketbrain prefers local SQLite first and Turso only when a shared remote brain is required."),

  // Refuted myths
  myth("myth_martingale", "Martingale doubling myth", "algorithmic_trading",
    "Myth: martingale doubling guarantees trading profit if you double after every loss. This claim is false; ruin arrives when the bankroll or table limit ends the sequence."),
  myth("myth_parameters", "More parameters prevent overfitting myth", "llm",
    "Myth: more parameters always prevent overfitting in neural networks. This claim is false; capacity without regularization or data can memorize noise."),
  myth("myth_highway_lanes", "Highway lanes eliminate traffic myth", "urban_planning",
    "Myth: adding highway lanes always eliminates traffic. This claim is false; induced demand and Braess-like rerouting often refill the new lanes."),
];

const edges = [
  // self_exciting_cascade
  edge("hawkes_process", "self_exciting_cascade", "mechanism_bridge"),
  edge("order_flow_clustering", "self_exciting_cascade", "mechanism_bridge"),
  edge("sir_contagion", "self_exciting_cascade", "mechanism_bridge"),
  edge("liquidity_cascades", "self_exciting_cascade", "mechanism_bridge"),
  edge("hawkes_process", "order_flow_clustering", "analogous_to"),
  edge("order_flow_clustering", "sir_contagion", "analogous_to"),

  // low_rank_compression
  edge("svd", "low_rank_compression", "mechanism_bridge"),
  edge("lora", "low_rank_compression", "mechanism_bridge"),
  edge("pca", "low_rank_compression", "mechanism_bridge"),
  edge("svd", "lora", "analogous_to"),

  // policy_as_code_guardrail
  edge("azure_security_policy", "policy_as_code_guardrail", "mechanism_bridge"),
  edge("data_governance", "policy_as_code_guardrail", "mechanism_bridge"),
  edge("preflight_checklists", "policy_as_code_guardrail", "mechanism_bridge"),
  edge("azure_security_policy", "data_governance", "analogous_to"),

  // anomaly_memory_defense
  edge("immune_memory", "anomaly_memory_defense", "mechanism_bridge"),
  edge("zero_trust", "anomaly_memory_defense", "mechanism_bridge"),
  edge("immune_memory", "zero_trust", "analogous_to"),

  // decentralized_trail_reinforcement
  edge("ant_colony", "decentralized_trail_reinforcement", "mechanism_bridge"),
  edge("limit_order_book", "decentralized_trail_reinforcement", "mechanism_bridge"),
  edge("ant_colony", "limit_order_book", "analogous_to"),

  // layered_failure_defense
  edge("swiss_cheese", "layered_failure_defense", "mechanism_bridge"),
  edge("circuit_breakers", "layered_failure_defense", "mechanism_bridge"),
  edge("backtest_overfitting", "layered_failure_defense", "mechanism_bridge"),
  edge("swiss_cheese", "circuit_breakers", "analogous_to"),

  // opposing_wave_cancellation
  edge("noise_canceling", "opposing_wave_cancellation", "mechanism_bridge"),
  edge("delta_neutral_hedging", "opposing_wave_cancellation", "mechanism_bridge"),
  edge("noise_canceling", "delta_neutral_hedging", "analogous_to"),

  // critical_threshold_tipping_point
  edge("ising_model", "critical_threshold_tipping_point", "mechanism_bridge"),
  edge("volatility_regime", "critical_threshold_tipping_point", "mechanism_bridge"),
  edge("ising_model", "volatility_regime", "analogous_to"),

  // upfront_prep_latency_reduction
  edge("mise_en_place", "upfront_prep_latency_reduction", "mechanism_bridge"),
  edge("kv_cache", "upfront_prep_latency_reduction", "mechanism_bridge"),
  edge("mise_en_place", "kv_cache", "analogous_to"),

  // Game Boy
  edge("pocket_calculator", "low_power_portable_lcd", "mechanism_bridge"),
  edge("handheld_games", "low_power_portable_lcd", "mechanism_bridge"),
  edge("pocket_calculator", "handheld_games", "analogous_to"),

  // 2007 iPhone
  edge("mobile_phone", "direct_manipulation_pocket_computer", "mechanism_bridge"),
  edge("multi_touch", "direct_manipulation_pocket_computer", "mechanism_bridge"),
  edge("mobile_internet", "direct_manipulation_pocket_computer", "mechanism_bridge"),

  // Smart glasses
  edge("eyewear", "hands_free_contextual_overlay", "mechanism_bridge"),
  edge("aviation_hud", "hands_free_contextual_overlay", "mechanism_bridge"),
  edge("voice_ai", "hands_free_contextual_overlay", "mechanism_bridge"),
];

const corpus = {
  version: 1,
  description:
    "Realistic 12-domain PocketBrain seed corpus with overlapping terminology, shared mechanisms, evolving preferences, and refuted myths.",
  domains: [
    "linear_algebra",
    "stochastic_processes",
    "physics",
    "algorithmic_trading",
    "llm",
    "cloud_security",
    "data_governance",
    "biology",
    "distributed_systems",
    "game_theory",
    "aviation_safety",
    "consumer_electronics",
    "gaming",
    "telecom",
    "hci_hardware",
    "web",
    "optics",
    "ai",
    "wearables",
    "hardware",
    "operations",
    "urban_planning",
    "logistics",
    "biomimicry",
    "culinary",
    "music",
  ],
  memories,
  edges,
  preference_chain: ["kim_theme_v1", "kim_theme_v2", "kim_theme_v3"],
  myths: [
    { id: "myth_martingale", visit_count: 20 },
    { id: "myth_parameters", visit_count: 20 },
    { id: "myth_highway_lanes", visit_count: 20 },
  ],
};

const out = join(dirname(fileURLToPath(import.meta.url)), "real-world-corpus.json");
writeFileSync(out, `${JSON.stringify(corpus, null, 2)}\n`);
console.log(`Wrote ${memories.length} memories and ${edges.length} edges to ${out}`);

function mem(id, title, domain, kind, content) {
  return {
    id,
    title,
    content,
    summary: content.split(". ")[0] + ".",
    kind,
    domain,
    scope: "global",
    status: "active",
    confidence: "verified",
    pinned: false,
  };
}

function mech(id, title, content) {
  return mem(id, title, "mechanism", "mechanism", content);
}

function pref(id, title, scope, content) {
  return {
    id,
    title,
    content,
    summary: content,
    kind: "preference",
    domain: "preferences",
    scope,
    status: "active",
    confidence: "verified",
    pinned: id === "kim_theme_v3",
  };
}

function myth(id, title, domain, content) {
  return {
    id,
    title,
    content,
    summary: content,
    kind: "concept",
    domain,
    scope: "global",
    status: "active",
    confidence: "unverified",
    pinned: false,
  };
}

function edge(source_id, target_id, relation) {
  return { source_id, target_id, relation, weight: 1, note: `${source_id} ${relation} ${target_id}` };
}
