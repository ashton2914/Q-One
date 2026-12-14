use clap::{Parser, Subcommand};
use qone_server::build_router;
use qone_server::config::{
    default_config_path, load_or_create_identity_key, load_or_init_config, save_config,
};
use qone_server::db::Db;
use qone_server::keychain::{
    change_admin_password, create_admin, has_any_admin, list_admins, remove_admin,
    unlock_with_admin_password, KeychainState,
};
use qone_server::rpc::ServerState;
use std::path::PathBuf;
use std::sync::Arc;

#[derive(Parser)]
#[command(name = "q-one-server", version, about = "Q-One Collaboration Server")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Initialize data directory, config.json, and server identity key
    Init {
        #[arg(long, default_value = "./qone-server-data")]
        data_dir: PathBuf,
    },
    /// Start Q-One Server
    Serve {
        #[arg(long)]
        config: Option<PathBuf>,
        #[arg(long, default_value = "./qone-server-data")]
        data_dir: PathBuf,
        #[arg(long)]
        unlock: bool,
    },
    /// Manage Server Admin accounts
    Admin {
        #[command(subcommand)]
        action: AdminCommands,
    },
    /// Configure server / Web UI network settings
    Config {
        #[command(subcommand)]
        target: ConfigCommands,
    },
}

#[derive(Subcommand)]
enum AdminCommands {
    Add {
        #[arg(long)]
        username: String,
        #[arg(long)]
        display_name: Option<String>,
        #[arg(long, default_value = "./qone-server-data")]
        data_dir: PathBuf,
    },
    List {
        #[arg(long, default_value = "./qone-server-data")]
        data_dir: PathBuf,
    },
    Remove {
        #[arg(long)]
        username: String,
        #[arg(long, default_value = "./qone-server-data")]
        data_dir: PathBuf,
    },
    Passwd {
        #[arg(long)]
        username: String,
        #[arg(long, default_value = "./qone-server-data")]
        data_dir: PathBuf,
    },
}

#[derive(Subcommand)]
enum ConfigCommands {
    Webui {
        #[arg(long)]
        host: String,
        #[arg(long)]
        port: u16,
        #[arg(long)]
        config: Option<PathBuf>,
        #[arg(long, default_value = "./qone-server-data")]
        data_dir: PathBuf,
    },
}

fn main() {
    let cli = Cli::parse();
    match cli.command {
        Commands::Init { data_dir } => {
            let cfg_path = default_config_path(&data_dir);
            let cfg = load_or_init_config(&cfg_path, &data_dir).expect("init config failed");
            let (_, fp) = load_or_create_identity_key(&data_dir).expect("identity key failed");
            println!("Initialized Q-One Server in {}", data_dir.display());
            println!("Listen: {}:{}", cfg.host, cfg.port);
            println!("Identity Fingerprint: {fp}");
        }
        Commands::Config {
            target:
                ConfigCommands::Webui {
                    host,
                    port,
                    config,
                    data_dir,
                },
        } => {
            let cfg_path = config.unwrap_or_else(|| default_config_path(&data_dir));
            let mut cfg = load_or_init_config(&cfg_path, &data_dir).expect("load config failed");
            cfg.host = host;
            cfg.port = port;
            save_config(&cfg_path, &cfg).expect("save config failed");
            println!("Updated Web UI listen address to {}:{}", cfg.host, cfg.port);
        }
        Commands::Admin { action } => match action {
            AdminCommands::Add {
                username,
                display_name,
                data_dir,
            } => {
                let db = Db::open(&data_dir).expect("open db failed");
                let kc = KeychainState::default();
                if has_any_admin(&db).expect("check admins failed") {
                    let existing_admin = prompt_line("Existing Server Admin username: ");
                    let existing_pw =
                        rpassword::prompt_password("Existing Server Admin password: ")
                            .expect("read password failed");
                    unlock_with_admin_password(&db, &kc, &existing_admin, &existing_pw)
                        .expect("unlock failed");
                }
                let pw = rpassword::prompt_password(format!("New password for {username}: "))
                    .expect("read password failed");
                let confirm = rpassword::prompt_password("Confirm password: ")
                    .expect("read password failed");
                assert!(pw == confirm, "Passwords do not match.");
                let dname = display_name.unwrap_or_else(|| username.clone());
                let id = create_admin(&db, &kc, &username, &dname, &pw).expect("create admin failed");
                println!("Created Server Admin '{username}' ({id}).");
            }
            AdminCommands::List { data_dir } => {
                let db = Db::open(&data_dir).expect("open db failed");
                for admin in list_admins(&db).expect("list admins failed") {
                    println!("{}  ({})  created {}", admin.username, admin.id, admin.created_at);
                }
            }
            AdminCommands::Remove { username, data_dir } => {
                let db = Db::open(&data_dir).expect("open db failed");
                remove_admin(&db, &username).expect("remove admin failed");
                println!("Removed Server Admin '{username}'.");
            }
            AdminCommands::Passwd { username, data_dir } => {
                let db = Db::open(&data_dir).expect("open db failed");
                let kc = KeychainState::default();
                let old_pw = rpassword::prompt_password("Current password: ")
                    .expect("read password failed");
                let new_pw =
                    rpassword::prompt_password("New password: ").expect("read password failed");
                change_admin_password(&db, &kc, &username, &old_pw, &new_pw)
                    .expect("change password failed");
                println!("Updated password for Server Admin '{username}'.");
            }
        },
        Commands::Serve {
            config,
            data_dir,
            unlock,
        } => {
            let cfg_path = config.unwrap_or_else(|| default_config_path(&data_dir));
            let cfg = load_or_init_config(&cfg_path, &data_dir).expect("load config failed");
            let (identity_key, fp) =
                load_or_create_identity_key(&data_dir).expect("identity key failed");
            let db = Db::open(&data_dir).expect("open db failed");
            let state = Arc::new(ServerState::new(cfg.clone(), identity_key, db));

            if let Ok(env_pw) = std::env::var("QONE_SERVER_ADMIN_PASSWORD") {
                if let Some(first_admin) = list_admins(&state.db).ok().and_then(|v| v.into_iter().next()) {
                    unlock_with_admin_password(&state.db, &state.keychain, &first_admin.username, &env_pw)
                        .expect("QONE_SERVER_ADMIN_PASSWORD unlock failed");
                }
            } else if unlock {
                let uname = prompt_line("Server Admin username: ");
                let pw = rpassword::prompt_password("Server Admin password: ")
                    .expect("read password failed");
                unlock_with_admin_password(&state.db, &state.keychain, &uname, &pw)
                    .expect("unlock failed");
            }

            let addr = format!("{}:{}", cfg.host, cfg.port);
            println!("Q-One Server v{}", qone_server::SERVER_VERSION);
            println!("Identity Fingerprint: {fp}");
            println!("Listening on http://{addr}");
            println!("Web UI: http://{addr}/web/");
            println!(
                "Keychain state: {}",
                if state.keychain.is_unlocked() {
                    "Unlocked"
                } else {
                    "Locked (unlock via Web UI or RPC)"
                }
            );

            let rt = tokio::runtime::Runtime::new().expect("tokio runtime failed");
            rt.block_on(async move {
                let scheduler_state = Arc::clone(&state);
                tokio::spawn(async move {
                    let mut interval = tokio::time::interval(std::time::Duration::from_secs(60));
                    interval.tick().await;
                    loop {
                        interval.tick().await;
                        let (enabled, interval_hours, retain_count, data_dir) = {
                            let cfg = scheduler_state.config.read().await;
                            (
                                cfg.auto_backup_enabled,
                                cfg.auto_backup_interval_hours,
                                cfg.auto_backup_retain_count,
                                cfg.data_dir.clone(),
                            )
                        };
                        if !enabled {
                            continue;
                        }
                        let should_run = match qone_server::backup::list_backups(&data_dir) {
                            Ok(list) => {
                                let last_auto = list.into_iter().find(|b| b.trigger == "auto");
                                match last_auto {
                                    None => true,
                                    Some(b) => chrono::DateTime::parse_from_rfc3339(&b.created_at)
                                        .map(|dt| {
                                            chrono::Utc::now().signed_duration_since(dt.with_timezone(&chrono::Utc))
                                                >= chrono::Duration::hours(i64::from(interval_hours))
                                        })
                                        .unwrap_or(true),
                                }
                            }
                            Err(_) => false,
                        };
                        if should_run {
                            if let Err(e) = qone_server::backup::create_backup(
                                &scheduler_state.db,
                                &scheduler_state.project_locks,
                                &data_dir,
                                "auto",
                                Some(retain_count),
                            )
                            .await
                            {
                                eprintln!("Scheduled auto-backup failed: {e}");
                            }
                        }
                    }
                });

                let listener = tokio::net::TcpListener::bind(&addr)
                    .await
                    .expect("bind failed");
                axum::serve(
                    listener,
                    build_router(state).into_make_service_with_connect_info::<std::net::SocketAddr>(),
                )
                    .await
                    .expect("serve failed");
            });
        }
    }
}

fn prompt_line(prompt: &str) -> String {
    use std::io::{self, Write};
    print!("{prompt}");
    io::stdout().flush().ok();
    let mut line = String::new();
    io::stdin().read_line(&mut line).expect("read line failed");
    line.trim().to_string()
}
