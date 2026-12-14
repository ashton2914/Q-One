use clap::{Parser, Subcommand};
use qone_server::config::{
    default_config_path, load_or_create_identity_key, load_or_init_config, save_config,
};
use std::path::PathBuf;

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
        Commands::Serve { .. } | Commands::Admin { .. } => {
            eprintln!("Serve and Admin commands will be wired in Tasks 4-6.");
            std::process::exit(1);
        }
    }
}
