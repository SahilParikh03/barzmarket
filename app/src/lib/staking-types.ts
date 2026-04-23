/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/barz_staking.json`.
 */
export type BarzStaking = {
  "address": "FsHtHtf2i18fFUbxAmp1VrpTmp7oz9w3VqGsQP34Jg3h",
  "metadata": {
    "name": "barz_staking",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Barz staking program"
  },
  "instructions": [
    {
      "name": "claim_rewards",
      "discriminator": [4, 144, 132, 71, 116, 23, 151, 80],
      "accounts": [
        { "name": "user", "writable": true, "signer": true },
        { "name": "staking_global", "pda": { "seeds": [{ "kind": "const", "value": [115, 116, 97, 107, 105, 110, 103, 95, 103, 108, 111, 98, 97, 108] }] } },
        { "name": "stake_account", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [115, 116, 97, 107, 101] }, { "kind": "account", "path": "user" }] } },
        { "name": "reward_vault", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [114, 101, 119, 97, 114, 100, 95, 118, 97, 117, 108, 116] }] } },
        { "name": "system_program", "address": "11111111111111111111111111111111" }
      ],
      "args": []
    },
    {
      "name": "deposit_rewards",
      "discriminator": [52, 249, 112, 72, 206, 161, 196, 1],
      "accounts": [
        { "name": "admin", "writable": true, "signer": true, "relations": ["staking_global"] },
        { "name": "staking_global", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [115, 116, 97, 107, 105, 110, 103, 95, 103, 108, 111, 98, 97, 108] }] } },
        { "name": "reward_vault", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [114, 101, 119, 97, 114, 100, 95, 118, 97, 117, 108, 116] }] } },
        { "name": "system_program", "address": "11111111111111111111111111111111" }
      ],
      "args": [{ "name": "amount", "type": "u64" }]
    },
    {
      "name": "initialize",
      "discriminator": [175, 175, 109, 31, 13, 152, 155, 237],
      "accounts": [
        { "name": "admin", "writable": true, "signer": true },
        { "name": "staking_global", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [115, 116, 97, 107, 105, 110, 103, 95, 103, 108, 111, 98, 97, 108] }] } },
        { "name": "barz_mint" },
        { "name": "barz_vault", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [98, 97, 114, 122, 95, 118, 97, 117, 108, 116] }] } },
        { "name": "reward_vault", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [114, 101, 119, 97, 114, 100, 95, 118, 97, 117, 108, 116] }] } },
        { "name": "system_program", "address": "11111111111111111111111111111111" },
        { "name": "token_program", "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
        { "name": "rent", "address": "SysvarRent111111111111111111111111111111111" }
      ],
      "args": []
    },
    {
      "name": "pause",
      "discriminator": [211, 22, 221, 251, 74, 121, 193, 47],
      "accounts": [
        { "name": "admin", "signer": true, "relations": ["staking_global"] },
        { "name": "staking_global", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [115, 116, 97, 107, 105, 110, 103, 95, 103, 108, 111, 98, 97, 108] }] } }
      ],
      "args": []
    },
    {
      "name": "stake",
      "discriminator": [206, 176, 202, 18, 200, 209, 179, 108],
      "accounts": [
        { "name": "user", "writable": true, "signer": true },
        { "name": "staking_global", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [115, 116, 97, 107, 105, 110, 103, 95, 103, 108, 111, 98, 97, 108] }] } },
        { "name": "stake_account", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [115, 116, 97, 107, 101] }, { "kind": "account", "path": "user" }] } },
        { "name": "user_barz_ata", "writable": true },
        { "name": "barz_vault", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [98, 97, 114, 122, 95, 118, 97, 117, 108, 116] }] } },
        { "name": "barz_mint" },
        { "name": "token_program", "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
        { "name": "system_program", "address": "11111111111111111111111111111111" }
      ],
      "args": [{ "name": "amount", "type": "u64" }, { "name": "lock_tier", "type": "u8" }]
    },
    {
      "name": "unpause",
      "discriminator": [169, 144, 4, 38, 10, 141, 188, 255],
      "accounts": [
        { "name": "admin", "signer": true, "relations": ["staking_global"] },
        { "name": "staking_global", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [115, 116, 97, 107, 105, 110, 103, 95, 103, 108, 111, 98, 97, 108] }] } }
      ],
      "args": []
    },
    {
      "name": "unstake",
      "discriminator": [90, 95, 107, 42, 205, 124, 50, 225],
      "accounts": [
        { "name": "user", "writable": true, "signer": true },
        { "name": "staking_global", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [115, 116, 97, 107, 105, 110, 103, 95, 103, 108, 111, 98, 97, 108] }] } },
        { "name": "stake_account", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [115, 116, 97, 107, 101] }, { "kind": "account", "path": "user" }] } },
        { "name": "user_barz_ata", "writable": true },
        { "name": "barz_vault", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [98, 97, 114, 122, 95, 118, 97, 117, 108, 116] }] } },
        { "name": "reward_vault", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [114, 101, 119, 97, 114, 100, 95, 118, 97, 117, 108, 116] }] } },
        { "name": "token_program", "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
        { "name": "system_program", "address": "11111111111111111111111111111111" }
      ],
      "args": []
    },
    {
      "name": "update_admin",
      "discriminator": [161, 176, 40, 213, 60, 184, 179, 228],
      "accounts": [
        { "name": "admin", "signer": true, "relations": ["staking_global"] },
        { "name": "staking_global", "writable": true, "pda": { "seeds": [{ "kind": "const", "value": [115, 116, 97, 107, 105, 110, 103, 95, 103, 108, 111, 98, 97, 108] }] } }
      ],
      "args": [{ "name": "new_admin", "type": "pubkey" }]
    }
  ],
  "accounts": [
    { "name": "StakeAccount", "discriminator": [80, 158, 67, 124, 50, 189, 192, 255] },
    { "name": "StakingGlobalState", "discriminator": [140, 76, 166, 3, 30, 88, 195, 24] }
  ],
  "errors": [
    { "code": 6000, "name": "BelowMinimumStake", "msg": "Stake amount is below the minimum required" },
    { "code": 6001, "name": "InvalidLockTier", "msg": "Invalid lock tier" },
    { "code": 6002, "name": "ActiveStakeExists", "msg": "An active stake already exists" },
    { "code": 6003, "name": "ProgramPaused", "msg": "Program is paused" },
    { "code": 6004, "name": "LockNotExpired", "msg": "Lock period has not expired" },
    { "code": 6005, "name": "Unauthorized", "msg": "Unauthorized" },
    { "code": 6006, "name": "NoStakers", "msg": "No stakers" },
    { "code": 6007, "name": "MathOverflow", "msg": "Math overflow" },
    { "code": 6008, "name": "InsufficientRewards", "msg": "Insufficient rewards" }
  ],
  "types": [
    {
      "name": "StakeAccount",
      "type": {
        "kind": "struct",
        "fields": [
          { "name": "owner", "type": "pubkey" },
          { "name": "amount", "type": "u64" },
          { "name": "weighted_shares", "type": "u64" },
          { "name": "lock_tier", "type": "u8" },
          { "name": "lock_start", "type": "i64" },
          { "name": "lock_end", "type": "i64" },
          { "name": "reward_debt", "type": "u128" },
          { "name": "bump", "type": "u8" }
        ]
      }
    },
    {
      "name": "StakingGlobalState",
      "type": {
        "kind": "struct",
        "fields": [
          { "name": "admin", "type": "pubkey" },
          { "name": "barz_mint", "type": "pubkey" },
          { "name": "total_weighted_shares", "type": "u64" },
          { "name": "total_staked", "type": "u64" },
          { "name": "total_stakers", "type": "u32" },
          { "name": "reward_index", "type": "u128" },
          { "name": "last_reward_deposit", "type": "i64" },
          { "name": "is_paused", "type": "bool" },
          { "name": "bump", "type": "u8" }
        ]
      }
    }
  ]
};
