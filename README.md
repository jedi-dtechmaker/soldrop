# SolDrop

A Solana Devnet USDC drop app. Senders sign in with Privy, create a funded escrow, and share a code. A Telegram bot verifies the code and sponsors a real USDC claim into its Devnet treasury. **The bank payout and receipt are simulated; no bank transfer takes place.**

## Workspace

```text
apps/web              Next.js sender app (Privy embedded Solana wallet)
apps/bot              grammY Telegram bot and claim sponsor
programs/escrow       Anchor program
```

## Requirements

- Node.js 22.13+ and pnpm 12.4.2. The bot uses Node's built-in SQLite API.
- For an optional **local** program build or deployment: Rust, Solana CLI, and Anchor CLI 0.31.1. The GitHub Actions workflow below installs these on the remote runner. For local installation, follow the [Anchor installation guide](https://www.anchor-lang.com/docs/installation), then install the matching Anchor CLI:

  ```sh
  cargo install --git https://github.com/coral-xyz/anchor avm --locked --force
  avm install 0.31.1
  avm use 0.31.1
  ```

- A [Privy](https://dashboard.privy.io/) app with email and Google login and embedded Solana wallets enabled, and localhost/deployment domains allowed.
- A Telegram bot token from BotFather.
- A Devnet SOL-funded deployment wallet, a separate Devnet SOL-funded bot fee payer, and Devnet USDC in the sender's embedded wallet. The mint is `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`. Get tokens from a Devnet USDC faucet and transfer them to the embedded wallet address displayed in the app. The sender also needs Devnet SOL for escrow creation and refunds.

## Deploy the escrow with GitHub Actions

The workflow in `.github/workflows/devnet-escrow.yml` builds the program on a GitHub-hosted runner, so the Solana and Anchor toolchains do not need to be installed locally. It runs a **build** without deployment credentials on pushes to the default branch and supports a separate manual **deploy** run that targets Solana Devnet. It does not run on pull requests.

1. Create an empty GitHub repository and push this project, including the workflow and `Cargo.lock`. Before committing, inspect `git status` and ensure no `.env`, `.secrets`, keypair JSON, or `target` files are staged. They are excluded by `.gitignore`.
2. On GitHub, open **Actions → Build or deploy escrow to Devnet** and check the build started by your push. You can also use **Run workflow** and select **build**. This checks the remote toolchain without requiring secrets or spending test SOL. The hosted runner is temporary; the workflow rebuilds for a deploy run.
3. Fund the Devnet deployer wallet using the [Solana faucet](https://faucet.solana.com/). If you have the Solana CLI installed, its public address can be obtained from the local keypair:

   ```sh
   solana-keygen pubkey .secrets/devnet-deployer-keypair.json
   ```

   For the keypair generated in this workspace, the public address is `2D7Lpg3j43AGVBHWiMz5bAgc7x2aVSARiA7fSd6HCP5p`. Deployment requires test SOL, and the amount depends on the built program size.
4. In your repository, go to **Settings → Secrets and variables → Actions → New repository secret**. Create these secrets by copying the entire JSON contents of each local file directly into the secret value:
   - `ESCROW_PROGRAM_KEYPAIR`: `target/deploy/escrow-keypair.json`
   - `DEVNET_DEPLOYER_KEYPAIR`: `.secrets/devnet-deployer-keypair.json`

   These files are private keys. Do not commit them or post them in chat. GitHub Actions secrets are available to workflow code, so only run reviewed code on a trusted default branch. Keep secure backups: deleting `target` deletes the existing program keypair, and the deployer is normally the program's upgrade authority.
5. After the build succeeds and the wallet is funded, run the workflow again with **deploy** selected. It verifies that the program keypair matches `Anchor.toml`, deploys to Devnet, and checks the resulting account. No mainnet deployment is configured.
6. After a successful deployment, set the program address printed in the workflow logs in both `NEXT_PUBLIC_ESCROW_PROGRAM_ID` in `apps/web/.env.local` and `ESCROW_PROGRAM_ID` in `apps/bot/.env`. Restart the web app and bot.

The program is deployed on Devnet. If a future workflow run fails, inspect the Actions logs; never share secret values while troubleshooting.

## Hosting the Devnet demo

The web app can run on Vercel and the Telegram bot as a single Render background worker, so your computer can be off. These are separate services; the escrow program is already deployed on Solana Devnet. Render's worker and persistent disk are paid resources; check the current price before creating them. The setup is for a test demo, not real payments.

1. Push the latest source to GitHub. In Vercel, import the repository, select **Next.js**, set the project root to `apps/web`, and use Node.js 22.x or 24.x. Configure the following Vercel environment variables before deploying (copy the existing values from `apps/web/.env.local`):
   - `NEXT_PUBLIC_PRIVY_APP_ID`
   - `NEXT_PUBLIC_SOLANA_RPC_URL` (the Devnet RPC URL)
   - `NEXT_PUBLIC_USDC_MINT`
   - `NEXT_PUBLIC_ESCROW_PROGRAM_ID`
   - `NEXT_PUBLIC_CLAIM_AUTHORITY`
   - `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` (optional; excludes `@`)
2. Deploy the web project and add its Vercel URL to the allowed domains in the Privy dashboard. Redeploy after changing any `NEXT_PUBLIC_` environment variable, which Next.js includes at build time. Configure Google login in Privy if you intend to use it.
3. In Render, choose **New → Blueprint**, connect the repository and select the root `render.yaml`. Review the worker plan and disk pricing. When prompted, provide:
   - `TELEGRAM_BOT_TOKEN`: the token already configured in `apps/bot/.env`.
   - `FEE_PAYER_KEYPAIR_JSON`: the complete JSON from `.secrets/devnet-bot-keypair.json` (the **bot** keypair, not the program or deployer keypair). Paste it directly into Render's secret field, not into chat or GitHub.
4. Start the Blueprint. It runs one worker and mounts `/var/data` for the bot's SQLite rate-limit database. Stop the local bot before using the hosted bot: two processes polling the same Telegram bot token conflict. The worker's printed public fee-payer address must equal `NEXT_PUBLIC_CLAIM_AUTHORITY` and have Devnet SOL.
5. Sign in on the hosted web app, fund the displayed sender wallet with Devnet SOL and USDC, and test a complete drop and Telegram claim. Use only demo bank details. The bank payout remains simulated; the bot's in-progress conversations and receipts are not durable across worker restarts.

The sender's drop codes are saved in the browser's local storage and are not shared between localhost and the hosted domain. Back up existing codes privately before changing browsers or origins. A disk preserves rate limits across worker restarts, but does not make them distributed across multiple bot instances. Do not scale this worker past one instance.

## Local development and optional local deployment

## Install and configure

```sh
pnpm install
cp -n apps/web/.env.example apps/web/.env.local
cp -n apps/bot/.env.example apps/bot/.env
solana config set --url devnet
```

Set `NEXT_PUBLIC_PRIVY_APP_ID` in `apps/web/.env.local` and `TELEGRAM_BOT_TOKEN` in `apps/bot/.env`.

The sender's embedded wallet is created by Privy when they sign in. To get its **full** public address, click “Copy address” on the balance card. Fund this address with both Devnet SOL and Devnet USDC:

1. Open the [Solana faucet](https://faucet.solana.com/), select Devnet, and request test SOL for the sender address.
2. Open the [Circle faucet](https://faucet.circle.com/), choose USDC and Solana Devnet, and request test USDC for the same address.

The bot fee payer and deployer each need Devnet SOL as well. In this workspace their local keypairs are `.secrets/devnet-bot-keypair.json` and `.secrets/devnet-deployer-keypair.json`. Both are ignored by Git. If they are missing on another machine, create them:

```sh
mkdir -p .secrets
chmod 700 .secrets
solana-keygen new --outfile .secrets/devnet-bot-keypair.json
solana-keygen new --outfile .secrets/devnet-deployer-keypair.json
solana address --keypair .secrets/devnet-bot-keypair.json
solana address --keypair .secrets/devnet-deployer-keypair.json
```

Use the Solana faucet to fund **each** public address. The public Devnet RPC endpoint is for the app's network requests; it is not the faucet, and its RPC airdrop is closed. Set `FEE_PAYER_KEYPAIR_PATH` in `apps/bot/.env` to the bot keypair's absolute path and set `NEXT_PUBLIC_CLAIM_AUTHORITY` in the web environment to its public address. These were filled in for the wallets generated in this workspace. `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` is optional and excludes the `@`. The deployer needs enough test SOL for program deployment, which can require more than one faucet request.

The repo's current program address is in `Anchor.toml` and `programs/escrow/src/lib.rs`. On the original machine its generated keypair is at `target/deploy/escrow-keypair.json` (ignored by Git): back it up securely before cleaning `target`. On a fresh clone, generate a program keypair and synchronize the ID:

```sh
mkdir -p target/deploy
solana-keygen new --no-bip39-passphrase --outfile target/deploy/escrow-keypair.json
anchor keys sync
```

Build and deploy from the repository root using a funded Devnet deployment wallet:

```sh
anchor build
anchor deploy --provider.cluster devnet --provider.wallet .secrets/devnet-deployer-keypair.json
solana address --keypair target/deploy/escrow-keypair.json
```

Set the resulting address as **both** `NEXT_PUBLIC_ESCROW_PROGRAM_ID` in `apps/web/.env.local` and `ESCROW_PROGRAM_ID` in `apps/bot/.env`. The deploy command above uses the funded deployer keypair. Never commit keypairs or populated environment files.

Run in separate terminals:

```sh
pnpm --filter @soldrop/web dev
pnpm --filter @soldrop/bot dev
```

Open `http://localhost:3000`, sign in, fund the displayed wallet with Devnet SOL and USDC, create a drop, and share the code privately. Send `/start` to the bot in a private chat, enter the code, choose a currency, enter simulated bank details, and confirm. The receipt links to the real Devnet claim transaction; funds arrive in the bot fee payer's USDC token account. Senders can refund an unclaimed drop in the web app. Account details are held in bot process memory only and the bot attempts to delete the account-number message; Telegram may retain messages depending on its own behavior.

## FX and operating limits

The bot uses the free [Exchange API](https://github.com/fawazahmed0/exchange-api), with its Cloudflare fallback, for USD conversion. Rates are updated daily, not continuously; the bot displays the published date and stops the flow when a rate is unavailable. USD uses a 1:1 USDC assumption. No API key is required.

Claim code hashes are public on-chain and an eight-character code can be guessed offline. The backend signer is therefore required for claims. The bot limits each Telegram user to five failed code attempts per hour using a local SQLite file. Run only one bot instance with this setup: it does not prevent distributed guessing across Telegram accounts, and its session state is in memory. Use a shared durable rate limiter and stronger claim authentication for production. The sender's codes and drop history are stored in browser local storage so they can be recovered and refunded; anyone with access to that browser can read them. The bot holds the real claimed Devnet USDC and the bank payout is simulated.

If a transaction confirmation is interrupted, check Solana Explorer before retrying. Demo sessions and simulated receipts are not durable. Do not use real bank details or real funds with this MVP.
