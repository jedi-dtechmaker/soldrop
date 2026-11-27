use anchor_lang::prelude::*;
use anchor_lang::solana_program::pubkey;
use anchor_spl::{associated_token::AssociatedToken, token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer}};

declare_id!("Gq5JeW5xHArcuQQDWVL8QEmjfr3Aw8gwopHFFmZng3fQ");
const USDC: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

#[program]
pub mod escrow {
    use super::*;
    pub fn create_drop(ctx: Context<CreateDrop>, code_hash: [u8; 32], amount: u64, claim_authority: Pubkey) -> Result<()> {
        require!(amount > 0, DropError::InvalidAmount);
        require!(claim_authority != Pubkey::default(), DropError::InvalidAuthority);
        let drop = &mut ctx.accounts.drop;
        drop.sender = ctx.accounts.sender.key();
        drop.claim_authority = claim_authority;
        drop.amount = amount;
        drop.bump = ctx.bumps.drop;
        token::transfer(CpiContext::new(ctx.accounts.token_program.to_account_info(), Transfer {
            from: ctx.accounts.sender_token.to_account_info(), to: ctx.accounts.vault.to_account_info(), authority: ctx.accounts.sender.to_account_info(),
        }), amount)?;
        Ok(())
    }
    pub fn claim_drop(ctx: Context<ClaimDrop>, code_hash: [u8; 32]) -> Result<()> {
        let bump = [ctx.accounts.drop.bump];
        let seeds: &[&[u8]] = &[b"drop", &code_hash, &bump];
        token::transfer(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), Transfer {
            from: ctx.accounts.vault.to_account_info(), to: ctx.accounts.destination.to_account_info(), authority: ctx.accounts.drop.to_account_info(),
        }, &[seeds]), ctx.accounts.vault.amount)?;
        token::close_account(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), CloseAccount {
            account: ctx.accounts.vault.to_account_info(), destination: ctx.accounts.sender.to_account_info(), authority: ctx.accounts.drop.to_account_info(),
        }, &[seeds]))?;
        Ok(())
    }
    pub fn cancel_drop(ctx: Context<CancelDrop>, code_hash: [u8; 32]) -> Result<()> {
        let bump = [ctx.accounts.drop.bump];
        let seeds: &[&[u8]] = &[b"drop", &code_hash, &bump];
        token::transfer(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), Transfer {
            from: ctx.accounts.vault.to_account_info(), to: ctx.accounts.sender_token.to_account_info(), authority: ctx.accounts.drop.to_account_info(),
        }, &[seeds]), ctx.accounts.vault.amount)?;
        token::close_account(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), CloseAccount {
            account: ctx.accounts.vault.to_account_info(), destination: ctx.accounts.sender.to_account_info(), authority: ctx.accounts.drop.to_account_info(),
        }, &[seeds]))?;
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(code_hash: [u8; 32])]
pub struct CreateDrop<'info> {
    #[account(mut)] pub sender: Signer<'info>,
    #[account(mut, token::mint = mint, token::authority = sender)] pub sender_token: Account<'info, TokenAccount>,
    #[account(address = USDC)] pub mint: Account<'info, Mint>,
    #[account(init, payer = sender, space = 8 + 32 + 32 + 8 + 1, seeds = [b"drop", code_hash.as_ref()], bump)] pub drop: Account<'info, DropAccount>,
    #[account(init_if_needed, payer = sender, associated_token::mint = mint, associated_token::authority = drop)] pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
#[instruction(code_hash: [u8; 32])]
pub struct ClaimDrop<'info> {
    pub claim_authority: Signer<'info>,
    /// CHECK: constrained to the original sender and receives account rent.
    #[account(mut, address = drop.sender)] pub sender: UncheckedAccount<'info>,
    #[account(address = USDC)] pub mint: Account<'info, Mint>,
    #[account(mut, close = sender, seeds = [b"drop", code_hash.as_ref()], bump = drop.bump, has_one = claim_authority)] pub drop: Account<'info, DropAccount>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = drop)] pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = mint)] pub destination: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
#[derive(Accounts)]
#[instruction(code_hash: [u8; 32])]
pub struct CancelDrop<'info> {
    #[account(mut)] pub sender: Signer<'info>,
    #[account(mut, token::mint = mint, token::authority = sender)] pub sender_token: Account<'info, TokenAccount>,
    #[account(address = USDC)] pub mint: Account<'info, Mint>,
    #[account(mut, close = sender, seeds = [b"drop", code_hash.as_ref()], bump = drop.bump, has_one = sender)] pub drop: Account<'info, DropAccount>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = drop)] pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
#[account]
pub struct DropAccount { pub sender: Pubkey, pub claim_authority: Pubkey, pub amount: u64, pub bump: u8 }
#[error_code]
pub enum DropError { #[msg("Amount must be greater than zero")] InvalidAmount, #[msg("Claim authority is required")] InvalidAuthority }
