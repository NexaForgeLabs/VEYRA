//! Veyra: goal pockets with locks and allowance pockets with caps.
//! The web app mirrors these rules; this contract is the source of truth.
#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env, String, Symbol};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    PocketNotFound = 1,
    Locked = 2,
    CapExceeded = 3,
    Insufficient = 4,
    Unauthorized = 5,
    NotAGoal = 6,
}

/// The emergency unlock waits this long before a locked goal can be withdrawn from.
pub const EMERGENCY_WAIT_SECS: u64 = 24 * 60 * 60;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Kind {
    Goal,
    Allowance,
    Free,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct Pocket {
    pub owner: Address,
    pub name: String,
    pub kind: Kind,
    pub target: i128,
    pub lock_until: u64,
    pub cap_per_period: i128,
    pub period_seconds: u64,
    pub balance: i128,
    pub drawn_this_period: i128,
    pub period_start: u64,
    /// Ledger timestamp the goal lock lifts at, or 0 when no unlock was requested.
    pub emergency_unlock_at: u64,
}

#[contract]
pub struct Veyra;

#[contractimpl]
impl Veyra {
    pub fn create_pocket(
        env: Env,
        owner: Address,
        id: Symbol,
        name: String,
        kind: Kind,
        target: i128,
        lock_until: u64,
        cap_per_period: i128,
        period_seconds: u64,
    ) {
        owner.require_auth();
        let pocket = Pocket {
            owner,
            name,
            kind,
            target,
            lock_until,
            cap_per_period,
            period_seconds,
            balance: 0,
            drawn_this_period: 0,
            period_start: env.ledger().timestamp(),
            emergency_unlock_at: 0,
        };
        env.storage().persistent().set(&id, &pocket);
    }

    /// Record a deposit. Token transfer wiring lands with the SAC integration issue.
    pub fn deposit(env: Env, id: Symbol, amount: i128) -> Result<i128, Error> {
        let mut pocket = Self::get(&env, &id)?;
        if amount <= 0 {
            return Err(Error::Insufficient);
        }
        pocket.balance += amount;
        env.storage().persistent().set(&id, &pocket);
        Ok(pocket.balance)
    }

    pub fn withdraw(env: Env, caller: Address, id: Symbol, amount: i128) -> Result<i128, Error> {
        caller.require_auth();
        let mut pocket = Self::get(&env, &id)?;
        if caller != pocket.owner {
            return Err(Error::Unauthorized);
        }
        let now = env.ledger().timestamp();
        if amount <= 0 || amount > pocket.balance {
            return Err(Error::Insufficient);
        }
        // The goal lock lifts only once a requested emergency unlock has aged 24 hours.
        if pocket.kind == Kind::Goal
            && pocket.lock_until > now
            && pocket.balance < pocket.target
            && (pocket.emergency_unlock_at == 0 || now < pocket.emergency_unlock_at)
        {
            return Err(Error::Locked);
        }
        if pocket.kind == Kind::Allowance && pocket.cap_per_period > 0 {
            if pocket.period_seconds > 0 && now - pocket.period_start >= pocket.period_seconds {
                pocket.period_start = now;
                pocket.drawn_this_period = 0;
            }
            if pocket.drawn_this_period + amount > pocket.cap_per_period {
                return Err(Error::CapExceeded);
            }
        }
        pocket.balance -= amount;
        pocket.drawn_this_period += amount;
        env.storage().persistent().set(&id, &pocket);
        Ok(pocket.balance)
    }

    /// Start the 24-hour emergency unlock clock on a goal pocket the caller owns.
    /// Returns the ledger timestamp the goal lock lifts at.
    pub fn request_emergency_unlock(
        env: Env,
        caller: Address,
        id: Symbol,
    ) -> Result<u64, Error> {
        caller.require_auth();
        let mut pocket = Self::get(&env, &id)?;
        if caller != pocket.owner {
            return Err(Error::Unauthorized);
        }
        if pocket.kind != Kind::Goal {
            return Err(Error::NotAGoal);
        }
        pocket.emergency_unlock_at = env.ledger().timestamp() + EMERGENCY_WAIT_SECS;
        env.storage().persistent().set(&id, &pocket);
        Ok(pocket.emergency_unlock_at)
    }

    /// Cancel a pending emergency unlock; the goal stays locked.
    pub fn cancel_emergency_unlock(env: Env, caller: Address, id: Symbol) -> Result<(), Error> {
        caller.require_auth();
        let mut pocket = Self::get(&env, &id)?;
        if caller != pocket.owner {
            return Err(Error::Unauthorized);
        }
        pocket.emergency_unlock_at = 0;
        env.storage().persistent().set(&id, &pocket);
        Ok(())
    }

    pub fn pocket(env: Env, id: Symbol) -> Result<Pocket, Error> {
        Self::get(&env, &id)
    }

    fn get(env: &Env, id: &Symbol) -> Result<Pocket, Error> {
        env.storage()
            .persistent()
            .get(id)
            .ok_or(Error::PocketNotFound)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{testutils::Address as _, testutils::Ledger as _, String as SorobanString};

    #[test]
    fn goal_lock_and_allowance_cap() {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(Veyra, ());
        let client = VeyraClient::new(&env, &contract_id);
        let owner = Address::generate(&env);
        let rent = Symbol::new(&env, "rent");
        client.create_pocket(
            &owner,
            &rent,
            &SorobanString::from_str(&env, "Rent"),
            &Kind::Goal,
            &100,
            &u64::MAX,
            &0,
            &0,
        );
        client.deposit(&rent, &50);
        assert_eq!(
            client.try_withdraw(&owner, &rent, &10),
            Err(Ok(Error::Locked))
        );
        client.deposit(&rent, &50);
        assert_eq!(client.withdraw(&owner, &rent, &10), 90);
    }

    #[test]
    fn emergency_unlock_waits_24h_and_can_be_cancelled() {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(Veyra, ());
        let client = VeyraClient::new(&env, &contract_id);
        let owner = Address::generate(&env);
        let rent = Symbol::new(&env, "rent");
        client.create_pocket(
            &owner,
            &rent,
            &SorobanString::from_str(&env, "Rent"),
            &Kind::Goal,
            &100,
            &u64::MAX,
            &0,
            &0,
        );
        client.deposit(&rent, &50);

        // Only goal pockets carry the emergency unlock.
        let spare = Symbol::new(&env, "spare");
        client.create_pocket(
            &owner,
            &spare,
            &SorobanString::from_str(&env, "Spare"),
            &Kind::Free,
            &0,
            &0,
            &0,
            &0,
        );
        assert_eq!(
            client.try_request_emergency_unlock(&owner, &spare),
            Err(Ok(Error::NotAGoal))
        );

        let now = env.ledger().timestamp();
        assert_eq!(
            client.request_emergency_unlock(&owner, &rent),
            now + EMERGENCY_WAIT_SECS
        );
        // Inside the wait the goal stays locked.
        env.ledger().set_timestamp(now + EMERGENCY_WAIT_SECS - 1);
        assert_eq!(
            client.try_withdraw(&owner, &rent, &10),
            Err(Ok(Error::Locked))
        );
        // Once the 24 hours pass the goal unlocks.
        env.ledger().set_timestamp(now + EMERGENCY_WAIT_SECS);
        assert_eq!(client.withdraw(&owner, &rent, &10), 40);

        // A cancelled request leaves the goal locked.
        client.request_emergency_unlock(&owner, &rent);
        client.cancel_emergency_unlock(&owner, &rent);
        env.ledger().set_timestamp(now + 10 * EMERGENCY_WAIT_SECS);
        assert_eq!(
            client.try_withdraw(&owner, &rent, &10),
            Err(Ok(Error::Locked))
        );
    }
}
