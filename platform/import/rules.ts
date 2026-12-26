/**
 * Rule 0 of the cutover import (`import_research.md` §2): a reviewed rule for every store,
 * table and entry the old stack keeps, so the census and the bundle builder never guess.
 * A store, table or entry no rule names stops that owner loudly; it is never read as a
 * default. The two exceptions are rules of their own with their reasons: a name the owner or
 * their agent gave at the image root or a center's top is theirs (`OWNER_NAMED`), and a folder
 * at the shared root holding folders alone is what the owner-box move left (`MOVE_LEFT`). Every
 * rule says what the import does with it:
 *
 * - `carry`: written live into the owner's object (admission, tier, the policy and the
 *   collections), and kept in the owner's archive beside it;
 * - `archive`: kept verbatim, read-only, under `/workspace/imported/` as the owner's files;
 * - `drop`: kept only in the final backup (credentials and sign-ins, which the owner
 *   connects again; run internals; the platform's own state).
 *
 * A store's tables have a rule each, or the store one rule for all of them: `archive`, a
 * byte copy that keeps every table, or `drop`, for a store that is the platform's own
 * whole (credentials, locks, sessions, receipts). Where the old stack lays it out:
 * `SHARED` is the shared data volume's root (`_data/`); `ACCOUNT` an owner's broker stores
 * (`.broker/accounts/<sha256(principal)>/`); `ROOT` the owner's volume image; `CENTER` one
 * command center in it; `SESSIONS` a center's `.agent-sessions/<center>/`.
 *
 * Sources: the old stack's own reviewed tables (`tinyassets/box_layout_migration.py`
 * `_census_rules`, `command_center_layout.py` `classify`, `storage_accounting.py`
 * `ROOT_ENTRIES`), read 2026-11-07 at `57e89b46b`, then swept: every `CREATE TABLE` of
 * `tinyassets/` placed in the store its module opens (`guards/old-tables.json`, which the
 * guards hold every table-mapped store to), and every name the old code joins onto a data
 * root or a center. The old code is deleted at the cutover; these rules are this job's own
 * from then on.
 */

export type Use = "carry" | "archive" | "drop";

/** The shared root's folder of what owners published, and in it the apps' route bindings. */
export const PUBLISHED = ".published";
export const PUBLISHED_APPS = "apps.json";

/** A SQLite store's rule: one for each of its tables, or one for the store whole. */
export interface StoreRule {
  readonly kind: "store";
  readonly tables: Readonly<Record<string, Use>> | "archive" | "drop";
  /**
   * Whose each row is, on a shared store whose rows are each one owner's (`owned`): each
   * owner's rows of its archived table archived to them alone. Null on every other store,
   * whose archive is the owner's whole.
   */
  readonly owner: RowOwner | null;
  readonly why: string;
}

/**
 * Whose a shared store's row is: the actor its `column` names, read as the old stack charged
 * it (`storage_accounting.py` `account_for_actor`): a principal is their own, and
 * `universe:<id>` is the owner the old stack's ownership record named (`universe_owner.py`
 * `owner_of`) when the row was written (`at`), as the move carried that record into their
 * image. The platform's own rows are the ones whose `column` is `platform.actor` and whose
 * `platform.column` is `platform.value`, dropped and counted. A row of a withheld owner (any
 * erasure fact names them) is withheld as they are; any other is refused (`orphan_row`),
 * never dropped unread.
 */
export interface RowOwner {
  readonly column: string;
  readonly at: string;
  readonly platform: { readonly actor: string; readonly column: string;
                       readonly value: string } | null;
}

/** An entry the import carries as the owner's files, every name below it walked. */
export interface UserRule {
  readonly kind: "user";
  readonly why: string;
}

/** An entry kept only in the final backup, not walked. */
export interface DropRule {
  readonly kind: "drop";
  readonly why: string;
}

/** A folder whose own entries each have a rule. */
export interface DirRule {
  readonly kind: "dir";
  readonly entries: Level;
  readonly why: string;
}

/**
 * A folder that must be absent or empty: what it holds is an unfinished erasure, refused
 * loudly (`unfinished_erasure`), never dropped and never carried.
 */
export interface EmptyRule {
  readonly kind: "empty";
  readonly why: string;
}

/**
 * A folder the owner-box move emptied file by file (`_publish_cutover`): it may hold folders
 * at any depth, never a file. The move moved or unlinked every file it could place and
 * refused to run on any other (`unattributed_files`), so a file here was written since or
 * is no file the move knew: refused (`unknown_entry`) and read on the host, never dropped.
 */
export interface HollowRule {
  readonly kind: "hollow";
  readonly why: string;
}

export type EntryRule = StoreRule | UserRule | DropRule | DirRule | EmptyRule | HollowRule;
export type Level = Readonly<Record<string, EntryRule>>;

/** Each name in each group with that group's use; a name in two groups is refused. */
function uses(groups: Partial<Record<Use, string>>): Readonly<Record<string, Use>> {
  const found: Record<string, Use> = {};
  for (const [use, names] of Object.entries(groups) as [Use, string][]) {
    for (const name of names.trim().split(/ +/)) {
      if (Object.hasOwn(found, name)) {
        throw new Error(`rule 0 names the table ${name} twice`);
      }
      found[name] = use;
    }
  }
  return Object.freeze(found);
}

/** One level from its parts; a name two parts give is refused. */
function level(...parts: readonly (readonly [string, EntryRule])[][]): Level {
  const found: Record<string, EntryRule> = {};
  for (const [name, rule] of parts.flat()) {
    if (Object.hasOwn(found, name)) {
      throw new Error(`rule 0 names the entry ${name} twice`);
    }
    found[name] = rule;
  }
  return Object.freeze(found);
}

/** Each name in `names` (split on spaces) with `rule`. */
function named(names: string, rule: EntryRule): (readonly [string, EntryRule])[] {
  return names.trim().split(/ +/).map((name) => [name, rule] as const);
}

const store = (tables: StoreRule["tables"], why: string): StoreRule =>
  Object.freeze({ kind: "store", tables, owner: null, why });
/** A shared store's `table` whose rows are each an owner's (`RowOwner`): theirs alone. */
const owned = (table: string, owner: RowOwner, why: string): StoreRule =>
  Object.freeze({ kind: "store", tables: uses({ archive: table }), owner, why });
const user = (why: string): UserRule => Object.freeze({ kind: "user", why });
const drop = (why: string): DropRule => Object.freeze({ kind: "drop", why });
const dir = (entries: Level, why: string): DirRule => Object.freeze({ kind: "dir", entries, why });
const empty = (why: string): EmptyRule => Object.freeze({ kind: "empty", why });
const hollow = (why: string): HollowRule => Object.freeze({ kind: "hollow", why });

/**
 * `account_deletion.py`'s two folders. Nothing writes them today (account deletion runs
 * through the broker's deletion job), so what one holds was left by earlier code: a home
 * staged for removal (`.deleting/<home>/`), or the receipt of an account deletion that did
 * not finish every phase (`.account-deletions/<fingerprint>-<time>.json`), whose person's
 * rows may still be in the stores the import would archive.
 */
const UNFINISHED_ERASURE = empty("an account deletion earlier code left unfinished " +
                                 "(`account_deletion.py`): fine absent or empty, refused " +
                                 "with anything in it");

const CREDENTIALS = "credentials and sign-ins: every owner connects again (research §2)";
const RUNTIME = "the platform's own runtime state, locks and receipts";
const MEMORY = "the owner's memory and history: kept verbatim (research §2)";

/**
 * The data root's runtime names whose every file the owner-box move regenerated or dropped
 * (`box_layout_migration.py` `_census_files`: `regenerated`, `dropped_roots`): platform
 * locks, liveness, staging and pointers, dropped whole at the image root and at the shared
 * root, the data root before the move, which left their folders there (`SHARED`).
 */
const MOVE_REGENERATED = ".runtime .workspace-staging .custody.lock .agent-turn-runners " +
  ".consumer_liveness .owner_tree .universe-tool-slots .outbound-proxy .run-execution-locks " +
  ".run-file-operation-locks .delivery-locks .workspace-family-locks .run_recovery.lock " +
  ".run_recovery.lock.pid .ui-preview.lock .deploy-pending.json .runtime_status.json " +
  ".worker_supervisor.json .engine_mcp_http_routes.json .scoped-reset.barrier scratch " +
  ".active_universe activity.log activity.log.1";

/**
 * The data root's other runtime names (`storage_accounting.py` `ROOT_ENTRIES`), dropped
 * whole at the image root, the owner box's data root (`owner_runtime.py`). At the shared
 * root the move placed what they held file by file, and refused what it could not, so
 * there they are ruled one by one (`SHARED_OWN`) or refused.
 */
const DATA_ROOT_RUNTIME = `${MOVE_REGENERATED} .owner-boxd .scoped-reset-journal ` +
  ".scoped-reset-staging .locks .layout.json .layout.lock .executors .node_registry.json " +
  "ledger.json .cutover-shared";

/** The outbound connections' ledger (`ConnectionLedger`): connections, grants, the vault. */
const OUTBOUND = store("drop", CREDENTIALS);

/**
 * The legacy domain stores (`storage_accounting.py` `ROOT_ENTRIES`: "legacy single-tenant
 * domain store"), a universe's own: at the image root, where the single-tenant data root was
 * the universe, and at a center's top, a universe's folder (`api/universe.py` reads
 * `<udir>/story.db` and `<udir>/knowledge.db`, `api/status.py` `<udir>/checkpoints.db`,
 * `storage/__init__.py` `_SUBSYSTEM_PATHS`). Run checkpoints drop (LangGraph's own, as
 * `.langgraph_runs.db`); the rest is what the owner's agent learned and wrote, archived.
 */
const LEGACY_DOMAIN: (readonly [string, EntryRule])[] = [
  ["checkpoints.db", store("drop", "run checkpoints")],
  ...named("episodic.db promises.db temporal.db versions.db draft_versions.db knowledge.db " +
           "story.db", store("archive", MEMORY)),
];

/**
 * The owner's legacy rules (`storage_accounting.py`: "untouched legacy rule source"), at a
 * center's top (`command_center_layout.py` `PLATFORM_DB_NAMES`) and in its sessions folder
 * (`agent_activities.py`: `.agent-sessions/<universe>/`, "beside `rules.db`").
 */
const LEGACY_RULES = store("archive", "the owner's legacy rules, kept to read");

/**
 * The main store's tables (`storage/schema.py` `STORES` and every module that opens
 * `storage.db_path`): in the image root (the owner-box move's owner rows), in a center
 * (`conversation_custody.py` keeps a center's own, `<center>/.tinyassets.db`), and under its
 * two older names (`storage/__init__.py` `_LEGACY_DB_FILENAMES`). Definitions, notes,
 * requests, turns and conversations the owner or their agent wrote are archived; branches,
 * queues, grants, receipts and the run machinery drop.
 */
const MAIN_TABLES = Object.freeze({
  archive: "branch_definitions goals universe_notes universe_rules user_requests " +
             "universe_work_targets universe_hard_priorities founder_home scheduled_work " +
             "agent_definitions author_definitions agent_turns agent_turn_rounds " +
             "agent_turn_tools universe_app_ui universe_app_ui_asset" +
           " conversation_custody_threads conversation_custody_messages inbound_receipts",
  drop: "deleted_principals llm_credential_deposit_owners llm_credential_custody " +
          "llm_credential_deposit_commits llm_credential_refresh_state author_forks " +
          "agent_component_lineage commons_bundles commons_bundle_sources " +
          "commons_bundle_versions command_center_release_series command_center_releases " +
          "command_center_release_evidence universes author_runtime_instances branches " +
          "universe_snapshots vote_windows action_records universe_acl request_admissions " +
          "branch_tasks_v2 branch_tasks_v2_quarantine request_admission_rollouts " +
          "automation_activations cloud_automation_controls cloud_automation_slice_triggers " +
          "cloud_automation_terminal_receipts background_branch_bindings " +
          "cloud_automation_continuations cloud_execution_continuations " +
          "app_principal_mappings app_channel_bindings operation_scopes action_approvals " +
          "agent_bindings action_result_outbox webhook_admissions webhook_inflight " +
          "assigned_queue_refusals provider_work_receipts provider_assignment_candidates " +
          "universe_owner request_storage_migration provider_work_bindings " +
          "provider_assignments universe_model_preferences connection_disconnections " +
          "native_shortlist_cache owner_view_receipts learned_model_evidence " +
          "learned_model_source_evidence refused_model_marks account_timezone owner_ui_prefs " +
          "command_center_adoptions command_center_update_requests " +
          "command_center_update_policies command_center_policy_requests " +
          "command_center_auto_receipts command_center_auto_status agent_request_usage " +
          "agent_request_attempts agent_request_usage_links agent_request_dispatches " +
          "agent_import_stages agent_interchange_idempotency agent_conversion_receipts " +
          "agent_conversion_receipt_links agent_conversion_receipt_owners capability_grants " +
          "webhook_hooks branch_heads vote_ballots request_admission_events " +
          "provider_work_execution_claims provider_invocation_reservations " +
          "served_provider_budget_reservations background_branch_attempts gate_claims " +
          "canonical_bindings goal_canonicals unreconciled_writes " +
          "branch_tasks_v2_maintenance_state scoped_reset_leases scoped_reset_operations " +
          "background_branch_authority_owners action_result_receipts app_event_admissions " +
          "webhook_deliveries owner_fence external_agent_catalogue_receipts " +
          "external_agent_cli_invocations external_agent_job_receipts user_accounts " +
          "user_sessions" +
        " agent_model_launches inbound_bindings inbound_installation_view " +
        "inbound_shared_bindings automation_activations_new " +
        "conversation_custody_database_binding conversation_custody_consumed_grants " +
        "conversation_custody_deletions conversation_custody_idempotency",
});
const MAIN = store(uses(MAIN_TABLES), "definitions, notes, requests, turns and conversations " +
                   "the owner or their agent wrote are archived; branches, queues, grants, " +
                   "receipts and the run machinery drop");
const MAIN_STORE_NAMES = Object.freeze([".tinyassets.db", ".workflow.db", ".author_server.db"]);

/**
 * The runs store's tables (`runs.py`, `runs_db_path` and the modules that open it: handoffs,
 * outcomes, attribution, conformance packs, branch versions, schedules, workspaces, run
 * files, deliveries, gate events): what the owner's agent defined, claimed or handed off is
 * archived (none goes live); run internals drop.
 */
const RUNS = store(uses({
  archive: "branch_versions branch_schedules branch_subscriptions teammate_messages handoff " +
           "handoff_transition outcome_event outcome_evidence outcome_evidence_transition " +
           "outcome_artifact outcome_artifact_source attribution_credit attribution_edge " +
           "conformance_pack handoff_artifacts " +
           // Each upload's name, type, digest and size, beside the upload the image's custody
           // carries (`IMAGE_CUSTODY`): what says which `<file_id>.body` is which file.
           "run_file_objects",
  drop: "runs run_events run_cancels run_terminal_outbox run_judgments run_receipts " +
        "run_file_operations run_file_allocations run_file_bindings " +
        "run_file_cleanup run_input_admissions run_lineage run_child_attachments " +
        "node_edit_audit branch_versions_migrations workspace_push_intents " +
        "scheduler_delivered_events contribution_events conversation_run_admissions " +
        "conversation_terminal_projections conversation_projection_cutover " +
        "graph_receivers graph_output_links graph_deliveries graph_delivery_attempts " +
        "graph_delivery_files graph_delivery_answers gate_event gate_event_cite " +
        "workspace_generations workspace_leases workspace_ledger workspace_outbox " +
        "workspace_waiters workspace_locks handoff_confirmation",
}), "what the owner's agent defined, claimed or handed off is archived (none goes live); run " +
    "internals drop");

// ---------------------------------------------------------------------------------------
// The shared data volume
// ---------------------------------------------------------------------------------------

/** The broker's fleet state: who the owners are and what they hold. */
const BROKER_STATE: Level = level([
  ["owner-identities.db", store(uses({
    carry: "owner_identities owner_admission",
    drop: "owner_volumes owner_snapshots box_records owner_box_secrets owner_box_revocations " +
          "routing_sequence deletion_jobs center_admissions",
  }), "who the owners are (the principal is the owner's name) and their admission; the " +
      "volume bindings are read by the census's backup gate, and the deletion jobs and the " +
      "deleted revocations are erasure facts (`erasure.ts`)")],
  ["next-wake.db", store("drop", "old wake times: no schedule goes live (research §2)")],
  ["ops.db", store("drop", RUNTIME)],
], named("fence.json architecture-signing.json", drop(RUNTIME)));

/** One owner's own broker stores (`.broker/accounts/<sha256(principal)>/`). */
export const ACCOUNT: Level = level([
  ["policy.db", store(uses({
    carry: "policy", archive: "receipts proposals", drop: "once_approvals spend_reservations",
  }), "the policy document carries, mapped to the new rules (policy.ts); its receipts and " +
      "proposals are audit history; one-time approvals expire in minutes and the spend " +
      "windows start fresh")],
  ["message_ledger.db", store("archive", "mail to outside agents whose grants do not carry " +
                              "(ADR-036), kept as the owner's record")],
  ["conversations.db", store(uses({
    carry: "collection_rows", archive: "message_bodies", drop: "collection_seqs",
  }), "collections carry through the object's write path, their old writers and times in " +
      "the archive; the high-water seq is the new object's own")],
  ["credentials", drop(CREDENTIALS)],
  [".deleted", drop("an erased owner's marker: the census counts it")],
]);

/**
 * The shared volume's root: the router's and the broker's stores, never an owner's files.
 * Before the owner-box move it was the data root. The move took each owner's entries into
 * their image and unlinked, file by file, what it dropped or regenerated, but left the
 * folders that held them, and kept the commons' entries where they were
 * (`box_layout_migration.py` `_census_files` `classify`, `_publish_cutover`: only each
 * center's own folders, `runs`, `.boxhost`, the credential vaults and the CLI homes are
 * removed whole), so the data root's own names sit here too.
 */
const SHARED_OWN: Level = level([
  [".broker", dir(level([
    ["state", dir(BROKER_STATE, "the broker's fleet state")],
    ["plans.db", store(uses({ carry: "plans", drop: "checkout_settlements" }),
                       "the tier carries; the Stripe ids go to the private cutover record")],
    ["credential-custody.db", store(uses({
      carry: "deleted_principals",
      drop: "llm_credential_deposit_owners llm_credential_custody " +
            "llm_credential_deposit_commits llm_credential_refresh_state box_model_sources",
    }), "erasure tombstones carry where their principal is known; credential custody drops")],
    ["outbound.db", OUTBOUND],
    // `outbound_connections.py` `broker_dispatch_config`: `.outbound-proxy/<grant digest>/`,
    // each grant's egress proxy runtime and its `audit.jsonl`, beside the ledger.
    [".outbound-proxy", drop("each outbound grant's egress proxy state and audit: its grant " +
                             "drops with the ledger's credentials")],
    ["inbound-installations.db", store("drop", "shared-app installs are made again")],
    ["mcp-events.db", store("drop", "event subscriptions are made again by each client")],
    ["accounts", drop("each owner's own stores, read by `ACCOUNT`")],
  ], named("credential-vault browser-vault", drop(CREDENTIALS))), "the credential broker's")],
  ...MAIN_STORE_NAMES.map((name) => [name, store(uses({
    drop: `${MAIN_TABLES.archive} ${MAIN_TABLES.drop}`,
  }), "the router's copy of the main store (its accounts and sessions, and whatever the " +
      "store's modules make in it): every owner's own rows are in their image, and AuthKit " +
      "signs each owner in")] as const),
  [".api-keys.sqlite3", store(uses({ drop: "api_keys api_key_request_counts" }),
                              "API keys are minted again (#5343: nothing is imported)")],
  [".hook-owners.sqlite3", store(uses({ drop: "hook_owners inbound_endpoints" }),
                                 "capability URLs target branches, which are gone; the census " +
                                 "counts them for the founder")],
  [".router-deleted-owners.sqlite3", store(uses({ carry: "deleted_owners" }),
                                           "erasure tombstones, by principal")],
  [".erasure-ledger.sqlite3", store(uses({ drop: "events initialized" }),
                                    "the router's erasure work log: each entry is an erasure " +
                                    "fact (`erasure.ts`)")],
  [".workos-revocations.sqlite3", store(uses({ drop: "revocations" }),
                                        "bearer revocations: sign-ins start again, and a " +
                                        "deleted one is an erasure fact (`erasure.ts`)")],
  [".boxhost", dir(level([
    ["boxhost.db", store(uses({ drop: "host boxes ops execs owner_destroys" }),
                         "the box host's generations and receipts: each owner destroy is an " +
                         "erasure fact (`erasure.ts`)")],
  ], named("boxhost.lock", drop(RUNTIME))), "the box host's private state")],
  [".owner_devices.db", store("drop", "the app registers again")],
  [".outside-client-authority.sqlite3", store("drop", "outside clients are made at each " +
                                              "client's first call (#5343)")],
  [".runtime", drop("sign-in and approval sessions: " + CREDENTIALS)],
  [PUBLISHED, dir(level([
    [PUBLISHED_APPS, drop("which owner each published app's slug names (`published_apps.py`): " +
                          "the survey reads it and holds each owner with one " +
                          "(`published_app`), since no door serves that app after `routes`")],
    ["apps.json.tmp", drop("a binding write cut short (`published_apps.py` `_write`): " +
                           "`apps.json` is the last whole one")],
    [".tinyassets.db", store("drop", "the commons' published definitions: there is no " +
                                     "commons now (their links: `untangle/s6-listings`)")],
    ["published_previews", drop("the commons' cached listing pictures (`public_run.py`)")],
    // The move's copies of what was published (`_build_databases`, `_database_target`): the
    // public rows of each table its census placed `published`.
    [".command-center-packages", drop("the commons' copy of the packages' published blobs and " +
                                      "versions: published blobs drop with the commons, as " +
                                      "each image's `packages.db` tables and `blobs` do")],
    [".runs.db", owned("branch_versions", {
      // `branch_versions.py` `publish_branch_version`: the version is charged to its publisher.
      column: "publisher",
      at: "published_at",
      // `selector_dispatch.py`: the platform's default selector, which it publishes itself.
      platform: { actor: "platform", column: "branch_def_id",
                  value: "platform_default_selector_v1_20260521" },
    }, "the public versions of each owner's branches, the commons' copy alone: archived to " +
       "their publisher, as the versions in their image's `.runs.db` are")],
  ]), "the router-readable copies of what owners published (`storage_accounting.py`)")],
  [".agent-sessions", hollow("what the move left of each center's sessions once it took them " +
                             "into the owner's image (`_build_cutover`): their folders")],
  [".universe-sidecars", hollow("what the move left of each center's sockets and consents " +
                                "once it took them into the owner's image: their folders")],
  // `.executors/<id>/.codex/config.toml` dropped as CLI state, `.platform`'s agent homes,
  // credential vaults and refresh locks dropped or removed (`classify`, `_remove_tree`).
  [".executors", hollow("the retired executors' folders, their CLI settings unlinked")],
  [".platform", hollow("the old platform folder, its agent homes and vaults removed")],
  // `classify`: the blob root's lock regenerated, each upload (`<id>.body`) moved to its
  // owner's image or unlinked; nothing else written there was the move's to place.
  [".run-file-custody", dir(level([
    [".blob-root.lock", drop("the blob root's lock (`blob_proof.py`), regenerated")],
  ]), "the run-file uploads' custody: each upload taken into its owner's image")],
  [".command-center-packages", drop("the published blobs the move kept in place (`classify`: " +
                                    "`published`): they drop with the commons, as each " +
                                    "image's `blobs` do")],
], named("wiki .wiki", drop("the commons wiki the move kept in place (`classify`: " +
                            "`published`): its pages name no author and no `commons_writers` " +
                            "row survived (the move refuses while one exists), so no page has " +
                            "an owner to carry it to; the commons is gone, as " +
                            "`.published/.tinyassets.db` drops")),
   named(".auth.db .hosted-model-auth.db", store("drop", CREDENTIALS)),
   named(".inbound-routing.sqlite3 .remote-ta-receipts.sqlite3 metering.db",
         store("drop", RUNTIME)),
   named(".source_channel_policy.db", store("drop", "a retired store nothing reads " +
                                             "(`box_layout_migration.py` `RETIRED_STORES`)")),
   named(".connect", drop(CREDENTIALS)),
   named(".locks .layout.json .layout.lock .owner-cutover.json " +
         ".ordinary-admission.json .router-credentials.json .disaster-restore.json " +
         ".platform-recovery.json platform-expected-instance.json release-state.json " +
         ".billing_webhook_verified.json .custody.lock .deploy-pending.json", drop(RUNTIME)),
   named(".deleting .account-deletions", UNFINISHED_ERASURE));

/** The shared root: its own entries, and the move's regenerated names it rules no other way. */
export const SHARED: Level = level(Object.entries(SHARED_OWN), named(MOVE_REGENERATED,
  drop(RUNTIME)).filter(([name]) => !Object.hasOwn(SHARED_OWN, name)));

// ---------------------------------------------------------------------------------------
// The owner's volume image
// ---------------------------------------------------------------------------------------

/**
 * The stores the owner-box move extracted into the owner's image root, each table by
 * `_census_rules`. Run internals, leases and checkpoints drop; tables that hold what the
 * owner or their agent wrote (definitions, notes, requests, schedules, turns) are archived,
 * since nothing fires with a new meaning (research §2: no schedule goes live).
 */
const ROOT_STORES: (readonly [string, EntryRule])[] = [
  [".tinyassets.db.prebudgetrepair.bak", store("drop", "a stale copy the old stack " +
                                              "dropped by name (`ROOT_ENTRIES`)")],
  [".centers.db", store(uses({ drop: "centers" }),
                        "the centers list: each center is carried as a folder")],
  ...MAIN_STORE_NAMES.map((name) => [name, MAIN] as const),
  [".runs.db", RUNS],
  [".langgraph_runs.db", store("drop", "run checkpoints (LangGraph's own tables)")],
  [".control_plane.db", store(uses({ archive: "triggers trigger_fires" }),
                              "old triggers, archived: none fires with a new meaning")],
  [".automations.db", store(uses({
    archive: "automations automation_attempts",
    drop: "universe_leases automations__rebuild command_center_auto_receipts " +
          "command_center_auto_status",
  }), "old automations, archived: the agent may make them again")],
  [".account_seats.db", store(uses({ drop: "account_seats seat_waiters chat_turn_failures" }),
                              RUNTIME)],
  [".engine_run_admissions.db", store(uses({ drop: "admissions dispatch_budget settlements" }),
                                      RUNTIME)],
  [".effector_consents.db", store("drop", "old consents: the new policy decides")],
  [".storage_accounting.db", store("drop", "the old quota ledger")],
  [".owner_devices.db", store("drop", "the app registers again")],
  [".outside-client-authority.sqlite3", store("drop", "outside clients are made again")],
  ...LEGACY_DOMAIN,
  [".command-center-packages", dir(level([
    ["packages.db", store(uses({
      archive: "pins extension_activations extension_bindings extension_revisions",
      drop: "blobs package_versions extension_hook_events extension_ui_projections",
    }), "the owner's installed packages and pins, archived; published blobs drop with the " +
        "commons")],
    // `command_center_packages.py` `store_blob`: `blobs/<sha256>.json`, one a package.
    ["blobs", drop("the content of each package the owner published: published blobs drop " +
                   "with the commons, as their `packages.db` table does")],
  ]), "the owner's packages")],
  ...named(".owner_leases.db wiki_trigger_attempts.db .node_eval.db " +
           ".external_write_receipts.db .idempotency.db .universe_seats.db",
           store("drop", RUNTIME)),
  ...named(".project_memory.db daemon_brain.db", store("archive", MEMORY)),
];

/** A center's harness sessions (`.agent-sessions/<center>/`). */
export const SESSIONS: Level = level([
  ["history.db", store("archive", "the harness's change history: " + MEMORY)],
  ["agent-activities.db", store("drop", "the agent's activity feed")],
  ["steering.db", store("drop", "mid-turn messages, emptied at every turn's end")],
  ["activity.db", store("drop", "the live view's recent tool calls")],
  ["rules.db", LEGACY_RULES],
  ["owner-control.lock", drop("the lock every owner-control write takes, never removed " +
                              "(`owner_control.py`): empty")],
  ["request-continuation.lock", drop("the bound answers' wake sweep's lock " +
                                     "(`control_plane/continuations.py`): empty")],
]);

/**
 * What the box's tools keep in their HOME, which was the image root: the box ran every owner
 * process with `HOME=/home/owner` (`boxes/gvisor_runtime.py`), the owner mount
 * (`owner_runtime.py` `OWNER_MOUNT`). The tools are the box image's (`Dockerfile`): pip's
 * user install and cache (`pip install` falls back to the user site, the venv being
 * read-only), npm and npx's cache and settings, git's and gh's settings and stored sign-ins,
 * and the browser's certificate store (Chromium, for Playwright).
 */
const BOX_HOME = ".cache .config .local .npm .npmrc .gitconfig .git-credentials .pki";

/**
 * The owner box's run-file custody (`run_file_capture.py` `_physical_store`, `blob_proof.py`):
 * each upload or captured file as `<file_id>.body`, which the move took into its owner's
 * image (`blob_targets`), carried verbatim (Fact 9; minted, `MINTED_IN`), beside the store's
 * own lock, index and interrupted writes. Its record is `run_file_objects` (`RUNS`).
 */
const IMAGE_CUSTODY: Level = level([
  [".blob-root.lock", drop("the blob store's lock (`blob_proof.py` `_LOCK_NAME`)")],
  [".blob-index.json", drop("the blob store's index of paths and digests " +
                            "(`_INDEX_NAME`), which `run_file_objects` keeps")],
]);

/** The image root: its own entries and stores; each center is matched by name (`CENTER`). */
export const ROOT: Level = level(ROOT_STORES, [
  [".run-file-custody", dir(IMAGE_CUSTODY, "the owner's uploads, each carried as theirs")],
  // No code of the box writes it, and the move sent none of its files to an owner
  // (`classify`: agent homes and vault files dropped, any other refused).
  [".platform", hollow("the old platform folder: no file of the owner's is there")],
  [".agent-home", drop("the engine CLIs' HOME: sign-ins and caches (research §2)")],
  [".agents", drop("the rollback engine's log (`rollback.py` `_append_rollback_log`: " +
                   "`<data root>/.agents/rollback.log`): run internals, as branches drop")],
  [".ta-cli", drop(CREDENTIALS)],
  [".universe-sidecars", drop("per-center daemon sockets and consents")],
  [".agent-sessions", drop("each center's sessions, read by `SESSIONS`")],
  [".source_channel_policy.db", store("drop", "a retired store nothing reads " +
                                      "(`box_layout_migration.py` `RETIRED_STORES`)")],
  [".remote-ta-receipts.sqlite3", store("drop", "a remote box's call receipts for retries")],
], named("wiki .wiki daemon_wikis", user("pages the owner and their agent wrote")),
   named("knowledge", user("the owner's knowledge as files (`knowledge_authority.py`: " +
                           "`<owner root>/knowledge/`)")),
   named("apps", user("the owner's apps' documents (`app_room.py`: " +
                      "`<root>/apps/<slug>/app.json`)")),
   named("starter", user("the starter's owner files (`starter/muse/checkins.py`: settings, " +
                         "goals, monitors)")),
   named("founder_offers", drop("market offers (`scoped_reset.py`): no market now")),
   named(".deleting .account-deletions", UNFINISHED_ERASURE),
   named(BOX_HOME, drop("the box's tools' HOME (`BOX_HOME`): caches, settings and sign-ins, " +
                        "as the engine CLIs' (`.agent-home`)")),
   named(DATA_ROOT_RUNTIME, drop(RUNTIME)));

// ---------------------------------------------------------------------------------------
// A command center (`command_center_layout.classify`)
// ---------------------------------------------------------------------------------------

/** What the person or their agent wrote in a center: carried as files (Fact 9). */
const USER_NAMES = "AGENTS.md soul.md soul_versions voice.md identity.md founder.md MEMORY.md " +
  "settings.yaml origin.md body.md orgchart.md projects.md goals.md index.md log.md skills " +
  "prompts extensions workflows bin notes notes.json wiki config.yaml workspace workspaces " +
  ".agent-workspace canon output artifacts PROGRAM.md progress.md design-proposals " +
  "feature-requests patch-requests timeline.json promises.json facts.json characters.json";

/** What the old daemon trusted in a center: its own records, credentials and runtime. */
const PLATFORM_NAMES = "soul.edit.md dispatcher_config.yaml activity.log status.json " +
  "universe.json work_targets.json ledger.json provider_definitions.json " +
  "hard_priorities.json requests.json branch_tasks.json branch_tasks_archive.json " +
  "auto_ship_attempts.jsonl bid_execution_log.json enrichment_signals.json " +
  "worldbuild_signals.json platform-expected-instance.json executions runs reviews " +
  "discarded_targets archived app_refresh_sessions import import-verify verify lancedb " +
  ".provider-authority .credentials .credentials.json .credential-vault.json .oauth-refresh " +
  ".runtime .runtime_status.json .engine_mcp_config.json .engine_mcp_http_routes.json .pause " +
  ".agent-sessions .consumer_liveness .quarantine .workspace-staging .authoring_blobs " +
  ".worker_supervisor.json subscriptions.json .idle_cycle_stamp.json bid_ledger.json " +
  "settlements uptime-probe .provider-assignment-admission.lock .soul.lock " +
  ".auto_ship_attempts.jsonl.lock .provider_definitions.json.lock .subscriptions.json.lock " +
  ".branch_tasks.json.lock .bid_execution_log.json.lock";

export const CENTER: Level = level(
  named(USER_NAMES, user("what the person or their agent wrote (classify: user)")),
  named(PLATFORM_NAMES, drop("what the old daemon trusted (classify: platform)")),
  [
    [".conversation_memory.db", store(uses({
      archive: "conversation_turns conversation_learned owner_sends",
      drop: "conversation_backfill conversation_run_admissions " +
            "conversation_terminal_projections conversation_projection_cutover " +
            "owner_view_receipts reads",
    }), "the conversations themselves are archived (an engine session cannot be faked, " +
        "Fact 8); their run bookkeeping drops")],
    [".conversation_attention.db", store("drop", "read marks")],
    [".subscription_state.db", store("drop", CREDENTIALS)],
    [".pending_requests.db", store("archive", "the questions the agent asked the owner")],
    [".usage_ledger.db", store("drop", "the old usage ledger")],
    [".authoring.db", store("archive", "drafts and their versions: " + MEMORY)],
    [".effector_consents.db", store("drop", "old consents: the new policy decides")],
    // `storage/platform_state_move.py` `_move_one`: the center's own consents store, renamed
    // with `SUPERSEDED_SUFFIX` when consents moved out of the center; none was carried forward.
    [".effector_consents.db.premigration", store("drop", "the consents store the old stack " +
                                                 "set aside and stopped reading: old consents, " +
                                                 "as the store's own")],
    ["rules.db", LEGACY_RULES],
    ["steering.db", store("drop", "mid-turn messages, emptied at every turn's end")],
    // A center's own main and runs stores (`conversation_custody.py`, research §1: a
    // center's stores sit at its top), and their checkpoints.
    ...MAIN_STORE_NAMES.map((name) => [name, MAIN] as const),
    [".runs.db", RUNS],
    [".langgraph_runs.db", store("drop", "run checkpoints (LangGraph's own tables)")],
    [".remote-ta-receipts.sqlite3", store("drop", "a remote box's call receipts for retries")],
    ...LEGACY_DOMAIN,
    // The ledger's file name at a center's top. `ConnectionLedger` opens the path its caller
    // gives, and older callers gave `<base>/outbound.db`; which one gave a center is not
    // pinned. Its rows are the ledger's grants and vault, so it drops as the broker's does.
    ["outbound.db", OUTBOUND],
    [".lock", drop("the center's own lock (`UNIVERSE_ENTRIES`)")],
    ...named("Activities.error.txt Activities.md Activities.tools.json",
             user("what the activities' conversion wrote the owner " +
                  "(`activity_shape_migration.py` `_write_owner_file`)")),
  ],
  named("apps", user("the owner's apps' documents (`app_room.py`)")),
  named("agents", user("the center's agents as files (`agent_definition.py`: " +
                       "`agents/<slug>/AGENTS.md`, `settings.yaml`)")),
  named("previews", user("the custom UI's rendered previews (`ui_preview.py`)")),
  named("starter", user("the starter's owner files (`starter/muse/checkins.py`)")),
  // The agent's tools ran in its center (`agent_loop/owner_tools.py`: `cwd` the center), and
  // these are the names the box image's tools make there themselves: git's repository, npm's
  // packages and manifests, Python's bytecode and pytest's cache.
  named(".git node_modules package.json package-lock.json __pycache__ .pytest_cache",
        user("what the box's tools made in the agent's working folder: the owner's work, the " +
             "regenerable trees left in the final backup by the sync's defaults " +
             "(`DEFAULT_IGNORES`) as anywhere in the workspace")),
  named(".wiki_write_back_destination_markers.db .external_write_receipts.db .idempotency.db",
        store("drop", RUNTIME)),
  // The four locks' names before they were dotted (1871d58cf, e09750aab): `branch_tasks.py`,
  // `auto_ship_ledger.py`, `subscriptions.py`, `bid/execution_log.py` `_lock_path`. Each
  // `flock`ed, never removed, and left in place by the rename.
  named("branch_tasks.json.lock auto_ship_attempts.jsonl.lock subscriptions.json.lock " +
        "bid_execution_log.json.lock", drop("a lock the old daemon took beside its record " +
                                            "before the name was dotted: empty")),
);

/** Python's temporary names' minted part (`tempfile._RandomNameSequence`): eight of these. */
export const PYTHON_TEMPORARY = "[a-z0-9_]{8}";

/** The names `tempfile.mkstemp(prefix=..., suffix=...)` makes, and no other. */
function mkstemp(prefix: string, suffix = ""): RegExp {
  const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
  return new RegExp(`^${literal(prefix)}${PYTHON_TEMPORARY}${literal(suffix)}$`);
}

/**
 * The names a level's own code mints, each family by its exact pattern (the minted part's
 * own grammar), never a looser one.
 */
const MINTED_IN: ReadonlyMap<Level, readonly (readonly [RegExp, EntryRule])[]> = new Map([
  [SESSIONS, [
    // `bound_requests.py` `execution_attempt`: `request-<sha256 of the request id>.lock`.
    [/^request-[0-9a-f]{64}\.lock$/, drop("one bound request's execution lock: empty")],
    // `agent_sessions.py` `_record_path`: `<sha256 of the thread key, 32 hex>.json`, which
    // native session a thread resumed. An engine's session cannot be carried (Fact 8), and
    // only readers of these remain: records earlier code left.
    [/^[0-9a-f]{32}\.json$/, drop("which engine session a thread resumed: an engine's " +
                                  "session is never carried (Fact 8)")],
    // `agent_sessions.save`, until `cea945a5f`: `mkstemp(prefix=".record-", suffix=".tmp")`
    // beside the records, then renamed over one; a stop between the two leaves it.
    [mkstemp(".record-", ".tmp"), drop("a session record's write a stop cut short: a " +
                                       "temporary of what drops")],
    // `agent_sessions.py`, until `cea945a5f`: `_record_path(...).with_suffix(".lock")`, the
    // `flock` that kept two turns from resuming one native session at once; never removed.
    [/^[0-9a-f]{32}\.lock$/, drop("a session record's resume lock: empty")],
  ]],
  [SHARED, [
    // `cutover_control.py` `_write`: `mkstemp(prefix=".cutover-")` beside
    // `.ordinary-admission.json`; `restore_recovery.py` `write_layout`:
    // `mkstemp(prefix=".platform-layout-")` beside `.layout.json`. Both records drop.
    [mkstemp(".cutover-"), drop("the admission record's write a stop cut short: a temporary " +
                                "of what drops")],
    [mkstemp(".platform-layout-"), drop("the layout record's write a stop cut short: a " +
                                        "temporary of what drops")],
  ]],
  [BROKER_STATE, [
    // `broker/fence.py`: `mkstemp(prefix=".fence.")` beside `fence.json`, which drops.
    [mkstemp(".fence."), drop("the fence's write a stop cut short: a temporary of what drops")],
  ]],
  [IMAGE_CUSTODY, [
    // `run_files.py` `_ID` (`uuid4().hex`) and `run_file_capture.py`: `<file_id>.body`.
    [/^[0-9a-f]{32}\.body$/, user("an upload or captured file, verbatim (Fact 9)")],
    // `blob_proof.py`: `_TEMP_PREFIX` and `secrets.token_hex(16)`, a write a stop cut short.
    [/^\.blob-tmp-[0-9a-f]{32}$/, drop("a blob write a stop cut short: never published")],
  ]],
  [CENTER, [
    // `providers/definition.py` `_write`: `mkstemp(prefix=".provdef-", suffix=".json.tmp")`
    // beside `provider_definitions.json`.
    [mkstemp(".provdef-", ".json.tmp"), drop("the provider definitions' write a stop cut " +
                                             "short: a temporary of what drops")],
  ]],
]);

/** A center's name, as the old stack minted it (`owner_centers.py`). */
export const CENTER_NAME = /^[A-Za-z0-9_-]{1,128}$/;
/** A broker account's folder: the owner's principal's SHA-256. */
export const ACCOUNT_NAME = /^[0-9a-f]{64}$/;
/** SQLite's sidecars beside a store: claimed by the store, never entries of their own. */
export const SIDECAR = /^(.+)-(wal|shm|journal)$/;
/** A store's old backup copy beside it (`classify`'s `.bak-*` family). */
const BACKUP_COPY = /^(.+\.db)\.bak-[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** The minted heartbeat family (`classify`'s one minted pattern). */
const MINTED = /^\.worker_supervisor\.[^.][^/]*\.json$/;
const HEARTBEAT = drop(RUNTIME);

/**
 * The rule of `name` at `at`, by exact name, then a store's backup copy (the store's own
 * rule) or a minted heartbeat (drop); `null` when no rule names it.
 */
export function ruleOf(at: Level, name: string): EntryRule | null {
  if (Object.hasOwn(at, name)) {
    return at[name]!;
  }
  const copy = BACKUP_COPY.exec(name);
  const base = copy === null ? undefined : at[copy[1]!];
  if (base !== undefined && base.kind === "store") {
    return base;
  }
  if (MINTED.test(name)) {
    return HEARTBEAT;
  }
  return (MINTED_IN.get(at) ?? []).find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

/**
 * Whether `rule` is one for the platform's own entries: any kind but `user`, whose names are
 * the ones an owner or their agent writes under.
 */
const platforms = (rule: EntryRule | null): boolean => rule !== null && rule.kind !== "user";

/**
 * A name made from one of the platform's own is the platform's, whatever the old code or SQLite
 * appended: a name that begins with a platform file's name (one holding a `.`: a store, a
 * record, a dotted folder), then `.` or `-`, takes that name as its base. One rule covers
 * every suffix the sweep found (the decision log's "Derived names"): SQLite's `-wal`, `-shm`,
 * `-journal` and `-mj<hex>` (`SIDECAR`, claimed by its store only while the store is there,
 * so an orphan reaches no rule), backup copies (`BACKUP_COPY`'s `.bak-*`, `.<tag>.bak`,
 * `storage/__init__.py`'s `.legacy-<stamp>` and its siblings, `platform_state_move.py`'s
 * `.premigration`), a move's `.cutover` (`box_layout_migration.py`), a digest's `.sha256`
 * (`agent_file_migration.py`), an atomic write's `.tmp`, `.<tag>.tmp`, `.partial`, `.new`,
 * and a lock's `.lock`, stacked or not, under any tag or stamp: a new suffix after a full
 * platform name needs no new row. A plain word (`runs`, `state`, `scratch`) is no base: an
 * owner's `state.md` or `scratch-notes.md` is theirs, never a copy the platform made (it
 * copies files, and its files are dotted).
 *
 * The shapes the rule cannot see stay as rows (`DERIVED`):
 *
 * - a leading dot before the name (`.<name>.<tag>.tmp`, `.subscriptions.json.lock`:
 *   `subscription_lease.py`, `universe_files.py`): the name is read without it too, each
 *   leading dot in turn (a temporary of a dotted name's temporary);
 * - the extension replaced (Python's `with_suffix`: `published_apps.py`, `engine_mcp_http.py`,
 *   `scoped_reset.py`, `starter/muse/checkins.py`, `boxes/images.py`, `boxes/state.py`):
 *   `<stem>.tmp`, `<stem>.json.tmp`, `<stem>.new`, `<stem>.lock`; and a backup built on the
 *   stem beside the store (`memory/episodic.py` `migrate_episodic_schema_to_domain_neutral`:
 *   `<stem>.<tag>.<stamp>.bak`). The row is what follows `<stem>.`, closed under itself: one
 *   of these shapes made from a name of this row has that name's Python stem, which is the
 *   row's stem then what a shape holds before its last word (`json`, `<tag>.<stamp>`), so
 *   any number of those come first (`<stem>.<tag>.<stamp>.tmp`, the backup's temporary).
 *   Written without overlapping choices (pairs of segments, then at most one `json` among
 *   them: two would be a pair), so an owner's long name is read in polynomial time.
 *   The stem is matched only in these shapes, since a bare stem followed by `.` would take
 *   ordinary names (`status.md` beside `status.json`), so this row is only as whole as the
 *   sweep of the old code's stem-built names (the decision log's "Derived names"): a new one
 *   there needs a shape here.
 */
const PAIR = String.raw`[^.]+\.[^.]+\.`;
const DERIVED = Object.freeze({
  dot: /^\.(.+)$/,
  stem: new RegExp(String.raw`^(?:${PAIR})*(?:json\.(?:${PAIR})*)?` +
                   String.raw`(?:json\.tmp|tmp|new|lock|${PAIR}bak)$`),
});

/** A name less its last extension (`.db`, `.json`); a name with none, or a dotted one's own. */
const stemOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
};

/**
 * A name made from one of the platform's (`fromPlatform`): that name, or the stem the `stem`
 * row built on, and what follows it (empty when the name is the platform's own), any leading
 * dot read off first.
 */
export interface Derived {
  readonly base: string;
  readonly suffix: string;
}

/**
 * Whether `name` is a name `holds` takes, or made from one: read with and without each leading
 * dot (`DERIVED.dot`), it is a stem in `stems`, then `.` and the `stem` row (`DERIVED.stem`),
 * or it begins with a name holding a `.`, then `.` or `-`, where that name is one `holds`
 * takes or one the `stem` row makes (an episodic backup's `-journal`). The one derivation
 * every test of a platform name goes through, and closed under itself: a prefix of a prefix
 * is a prefix of the name, every leading dot is read off before the other rows, and the
 * `stem` row is closed under its own shapes. What it found, or null.
 */
function fromPlatform(name: string, holds: (base: string) => boolean,
                      stems: ReadonlySet<string>): Derived | null {
  if (holds(name)) {
    return { base: name, suffix: "" };
  }
  const stemIn = (form: string): string | null => {
    for (let end = form.indexOf(".", 1); end > 0; end = form.indexOf(".", end + 1)) {
      if (stems.has(form.slice(0, end)) && DERIVED.stem.test(form.slice(end + 1))) {
        return form.slice(0, end);
      }
    }
    return null;
  };
  const forms = [name];
  for (let form = DERIVED.dot.exec(name)?.[1]; form !== undefined;
       form = DERIVED.dot.exec(form)?.[1]) {
    forms.push(form);
  }
  for (const form of forms) {
    for (let end = 1; end < form.length; end++) {
      const base = form.slice(0, end);
      if ((form[end] === "." || form[end] === "-") && base.includes(".")) {
        if (holds(base)) {
          return { base, suffix: form.slice(end) };
        }
        const stem = stemIn(base);
        if (stem !== null) {
          return { base: stem, suffix: form.slice(stem.length) };
        }
      }
    }
    const stem = stemIn(form);
    if (stem !== null) {
      return { base: stem, suffix: form.slice(stem.length) };
    }
  }
  return null;
}

/** The stems of the names a level's rules give the platform (`fromPlatform`), once each. */
const STEMS = new Map<Level, ReadonlySet<string>>();
function stemsAt(at: Level): ReadonlySet<string> {
  let stems = STEMS.get(at);
  if (stems === undefined) {
    stems = new Set(Object.entries(at).flatMap(([name, rule]) =>
      platforms(rule) ? [stemOf(name)] : []));
    STEMS.set(at, stems);
  }
  return stems;
}

/**
 * Whether a rule of `at` gives `name` to the platform's own entries (`ruleOf`, so a store's
 * backup copy and a minted heartbeat too), or, no rule of `at` giving it, it is made from one
 * (`fromPlatform`): at a center, its stores, credentials and runtime, and their logs, copies,
 * temporaries and locks.
 */
export function platformNamed(at: Level, name: string): boolean {
  const rule = ruleOf(at, name);
  return rule !== null ? platforms(rule)
    : fromPlatform(name, (base) => platforms(ruleOf(at, base)), stemsAt(at)) !== null;
}

const LEVELS: readonly Level[] = [SHARED, ACCOUNT, ROOT, CENTER, SESSIONS];

/** Each rule of every level, by its name, and of every folder one walks. */
function rulesOf(at: Level): (readonly [string, EntryRule])[] {
  return Object.entries(at).flatMap(([name, rule]) => [
    [name, rule] as const, ...rule.kind === "dir" ? rulesOf(rule.entries) : [],
  ]);
}
const RULES = LEVELS.flatMap(rulesOf);
/**
 * Every name a `user` rule gives somewhere: an owner's word, wherever else a platform rule
 * gives it too (the shared root's `wiki`, the commons', is the owner's at the image root).
 */
const OWNER_RULED: ReadonlySet<string> =
  new Set(RULES.flatMap(([name, rule]) => platforms(rule) ? [] : [name]));
/** Every name the platform's own rules give and no `user` rule does, at every level. */
const PUBLISHED_NAMES: ReadonlySet<string> = new Set(RULES.flatMap(([name, rule]) =>
  platforms(rule) && !OWNER_RULED.has(name) ? [name] : []));
const PUBLISHED_STEMS: ReadonlySet<string> = new Set([...PUBLISHED_NAMES].map(stemOf));

/**
 * Whether `name` is one a `user` rule gives, at some level: a name an owner or their agent may
 * have chosen, so what the census prints says that much of it and never the name.
 */
export function ownerRuled(name: string): boolean {
  return OWNER_RULED.has(name);
}

/** Every store a rule names with a rule for each table, by its name. */
export const TABLED_STORES: readonly (readonly [string, ReadonlySet<string>])[] = Object.freeze(
  RULES.flatMap(([name, rule]) => rule.kind === "store" && typeof rule.tables !== "string"
    ? [[name, new Set(Object.keys(rule.tables))] as const] : []));

/**
 * Whether a rule for the platform's own entries (any but `user`, whose names are the ones an
 * owner or their agent writes under) gives `name` exactly, at any level, and no `user` rule
 * does (`ownerRuled`): a name this public file already prints, which the census may print
 * wherever it finds it unruled. A minted family's member never is: its minted part is no
 * schema name.
 */
export function published(name: string): boolean {
  return PUBLISHED_NAMES.has(name);
}

/**
 * The one rule for a name no rule of its level gives at the image root or a center's top,
 * the two folders the owner's agent worked in (the box's HOME, its tools' working folder):
 * the owner's files, as the old stack's own owner-box move carried every center entry it had
 * no rule for (`box_layout_migration.py`). A name a platform rule gives anywhere (`published`)
 * is the platform's out of place, never taken by it: refused, by its name; and so is a name
 * made from one (`fromPlatform`: an orphan store's log, a copy, a temporary, a lock), by its
 * digest, since what was appended may carry a tag no rule publishes. At every other level a name no
 * rule gives is refused, but a folder of folders at the shared root (`MOVE_LEFT`).
 */
export const OWNER_NAMED: UserRule = user("what the owner or their agent named: owner-made " +
  "names are the owner's files, carried verbatim (Fact 9), since dropping them cannot be " +
  "undone and carrying them can");
const OWNED_AT: ReadonlySet<Level> = new Set([ROOT, CENTER]);

/**
 * `OWNER_NAMED` where it holds for `name` at `at`, else `null`. `ruleOf` never answers it, so
 * what asks whether a platform rule claims a name (a center's name against the root's, the
 * erasure's read) is not misled.
 */
export function ownerNamed(at: Level, name: string): UserRule | null {
  return OWNED_AT.has(at) && ruleOf(at, name) === null && madeFrom(at, name) === null
    ? OWNER_NAMED : null;
}

/**
 * The one rule for a folder no rule names at the shared root, taken only when every entry
 * below it, at any depth, is a folder: what the owner-box move left of a folder it could not
 * place (`box_layout_migration.py` `classify`: an `unknown_dir`'s every file `dropped`, which
 * `_publish_cutover` unlinked, its folders kept). Its name may be an owner's, but nothing in it
 * is a file, so it drops whole. A folder holding any file, link or other entry is refused as
 * before.
 */
export const MOVE_LEFT: DropRule = drop("what the owner-box move left of a folder it could " +
  "not place, its files unlinked: folders alone, kept in the final backup");

/**
 * `MOVE_LEFT` where it holds (the shared root, the old data root), else `null`. `ruleOf` never
 * answers it: the walk takes it only for a folder that holds folders alone.
 */
export function moveLeft(at: Level): DropRule | null {
  return at === SHARED ? MOVE_LEFT : null;
}

/**
 * The platform name `name` is made from (`fromPlatform`): one a platform rule gives anywhere
 * (`published`), or one `at`'s own rules give the platform (null: a folder no level's rules
 * hold, a `hollow` one's), or null.
 */
export function madeFrom(at: Level | null, name: string): Derived | null {
  return fromPlatform(name, (base) => published(base)
    || (at !== null && platforms(ruleOf(at, base))), PUBLISHED_STEMS);
}

/** A table's use under `rule`, or `null` when the rule names no such table. */
export function tableUse(rule: StoreRule, table: string): Use | null {
  if (typeof rule.tables === "string") {
    return rule.tables;
  }
  return Object.hasOwn(rule.tables, table) ? rule.tables[table]! : null;
}
