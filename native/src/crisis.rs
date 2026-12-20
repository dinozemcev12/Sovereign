//! Time-limited diplomatic negotiations. Outcomes are data for the game to apply.
use std::collections::BTreeMap;

const MAX_CRISISES: usize = 4096;
const MAX_TTL: u64 = 24 * 30;
const MAX_COUNTERS: u8 = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Demand {
    TradeAgreement,
    LiftSanctions,
    /// The recipient would transfer this existing parcel to the proposer.
    Territory {
        parcel: u64,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Decision {
    Accept,
    Reject,
    Counter(Demand),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Resolution {
    Accepted,
    Rejected,
    Expired,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Crisis {
    pub id: u64,
    pub proposer: String,
    pub recipient: String,
    pub demand: Demand,
    pub created: u64,
    pub deadline: u64,
    pub counters: u8,
    pub resolution: Option<Resolution>,
    delivered: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Outcome {
    pub crisis_id: u64,
    pub proposer: String,
    pub recipient: String,
    pub demand: Demand,
    pub resolution: Resolution,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    InvalidParty,
    InvalidDeadline,
    InvalidDemand,
    Duplicate,
    Capacity,
    NotFound,
    AlreadyResolved,
    Expired,
    WrongActor,
    CounterLimit,
}

#[derive(Debug, Default)]
pub struct CrisisManager {
    next_id: u64,
    crises: BTreeMap<u64, Crisis>,
}

fn valid_party(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 8
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn valid_demand(demand: Demand) -> bool {
    !matches!(demand, Demand::Territory { parcel: 0 })
}

impl CrisisManager {
    pub fn get(&self, id: u64) -> Option<&Crisis> {
        self.crises.get(&id)
    }

    pub fn iter(&self) -> impl Iterator<Item = &Crisis> {
        self.crises.values()
    }

    /// Time is measured in game hours. Only one unresolved negotiation per pair is allowed.
    pub fn open(
        &mut self,
        proposer: &str,
        recipient: &str,
        demand: Demand,
        now: u64,
        ttl: u64,
    ) -> Result<u64, Error> {
        if !valid_party(proposer) || !valid_party(recipient) || proposer == recipient {
            return Err(Error::InvalidParty);
        }
        if !valid_demand(demand) {
            return Err(Error::InvalidDemand);
        }
        if ttl == 0 || ttl > MAX_TTL {
            return Err(Error::InvalidDeadline);
        }
        let deadline = now.checked_add(ttl).ok_or(Error::InvalidDeadline)?;
        self.tick(now);
        if self.crises.values().any(|c| {
            c.resolution.is_none()
                && ((c.proposer == proposer && c.recipient == recipient)
                    || (c.proposer == recipient && c.recipient == proposer))
        }) {
            return Err(Error::Duplicate);
        }
        if self.crises.len() >= MAX_CRISISES {
            return Err(Error::Capacity);
        }
        let id = self.next_id.max(1);
        self.next_id = id.checked_add(1).ok_or(Error::Capacity)?;
        self.crises.insert(
            id,
            Crisis {
                id,
                proposer: proposer.into(),
                recipient: recipient.into(),
                demand,
                created: now,
                deadline,
                counters: 0,
                resolution: None,
                delivered: false,
            },
        );
        Ok(id)
    }

    /// Only the current recipient can respond. A counteroffer swaps the parties
    /// and keeps the original deadline, preventing indefinite extensions.
    pub fn respond(
        &mut self,
        id: u64,
        actor: &str,
        decision: Decision,
        now: u64,
    ) -> Result<(), Error> {
        let c = self.crises.get_mut(&id).ok_or(Error::NotFound)?;
        if c.resolution == Some(Resolution::Expired) {
            return Err(Error::Expired);
        }
        if c.resolution.is_some() {
            return Err(Error::AlreadyResolved);
        }
        if now >= c.deadline {
            c.resolution = Some(Resolution::Expired);
            return Err(Error::Expired);
        }
        if now < c.created {
            return Err(Error::InvalidDeadline);
        }
        if actor != c.recipient {
            return Err(Error::WrongActor);
        }
        match decision {
            Decision::Accept => c.resolution = Some(Resolution::Accepted),
            Decision::Reject => c.resolution = Some(Resolution::Rejected),
            Decision::Counter(demand) => {
                if !valid_demand(demand) {
                    return Err(Error::InvalidDemand);
                }
                if c.counters >= MAX_COUNTERS {
                    return Err(Error::CounterLimit);
                }
                c.counters += 1;
                c.created = now;
                std::mem::swap(&mut c.proposer, &mut c.recipient);
                c.demand = demand;
            }
        }
        Ok(())
    }

    pub fn tick(&mut self, now: u64) {
        for c in self.crises.values_mut() {
            if c.resolution.is_none() && now >= c.deadline {
                c.resolution = Some(Resolution::Expired);
            }
        }
    }

    /// Returns each resolved outcome once. The caller should apply it immediately.
    /// Delivery flags are persisted along with the negotiations.
    pub fn take_outcomes(&mut self) -> Vec<Outcome> {
        let mut out = Vec::new();
        for c in self.crises.values_mut() {
            if let Some(resolution) = c.resolution {
                if !c.delivered {
                    out.push(Outcome {
                        crisis_id: c.id,
                        proposer: c.proposer.clone(),
                        recipient: c.recipient.clone(),
                        demand: c.demand,
                        resolution,
                    });
                    c.delivered = true;
                }
            }
        }
        out
    }

    /// Remove delivered history to free capacity without reusing identifiers.
    pub fn prune_delivered(&mut self) {
        self.crises.retain(|_, c| !c.delivered);
    }

    pub fn encode(&self) -> Vec<u8> {
        fn put_string(out: &mut Vec<u8>, s: &str) {
            out.push(s.len() as u8);
            out.extend_from_slice(s.as_bytes());
        }
        let mut b = b"SCR1".to_vec();
        b.extend_from_slice(&self.next_id.to_le_bytes());
        b.extend_from_slice(&(self.crises.len() as u32).to_le_bytes());
        for c in self.crises.values() {
            b.extend_from_slice(&c.id.to_le_bytes());
            put_string(&mut b, &c.proposer);
            put_string(&mut b, &c.recipient);
            match c.demand {
                Demand::TradeAgreement => b.push(0),
                Demand::LiftSanctions => b.push(1),
                Demand::Territory { parcel } => {
                    b.push(2);
                    b.extend_from_slice(&parcel.to_le_bytes());
                }
            }
            b.extend_from_slice(&c.created.to_le_bytes());
            b.extend_from_slice(&c.deadline.to_le_bytes());
            b.push(c.counters);
            b.push(match c.resolution {
                None => 0,
                Some(Resolution::Accepted) => 1,
                Some(Resolution::Rejected) => 2,
                Some(Resolution::Expired) => 3,
            });
            b.push(u8::from(c.delivered));
        }
        b
    }

    pub fn decode(bytes: &[u8]) -> Option<Self> {
        struct Reader<'a>(&'a [u8]);
        impl<'a> Reader<'a> {
            fn take(&mut self, n: usize) -> Option<&'a [u8]> {
                let (a, b) = self.0.split_at_checked(n)?;
                self.0 = b;
                Some(a)
            }
            fn byte(&mut self) -> Option<u8> {
                Some(self.take(1)?[0])
            }
            fn u64(&mut self) -> Option<u64> {
                Some(u64::from_le_bytes(self.take(8)?.try_into().ok()?))
            }
            fn party(&mut self) -> Option<String> {
                let n = self.byte()? as usize;
                if n > 8 {
                    return None;
                }
                let s = std::str::from_utf8(self.take(n)?).ok()?;
                valid_party(s).then(|| s.to_owned())
            }
        }
        let mut r = Reader(bytes.strip_prefix(b"SCR1")?);
        let next_id = r.u64()?;
        let n = u32::from_le_bytes(r.take(4)?.try_into().ok()?) as usize;
        if n > MAX_CRISISES {
            return None;
        }
        let mut crises = BTreeMap::new();
        for _ in 0..n {
            let id = r.u64()?;
            let proposer = r.party()?;
            let recipient = r.party()?;
            let demand = match r.byte()? {
                0 => Demand::TradeAgreement,
                1 => Demand::LiftSanctions,
                2 => Demand::Territory { parcel: r.u64()? },
                _ => return None,
            };
            let created = r.u64()?;
            let deadline = r.u64()?;
            let counters = r.byte()?;
            let resolution = match r.byte()? {
                0 => None,
                1 => Some(Resolution::Accepted),
                2 => Some(Resolution::Rejected),
                3 => Some(Resolution::Expired),
                _ => return None,
            };
            let delivered = match r.byte()? {
                0 => false,
                1 => true,
                _ => return None,
            };
            if id == 0
                || id >= next_id
                || proposer == recipient
                || !valid_demand(demand)
                || deadline <= created
                || deadline - created > MAX_TTL
                || counters > MAX_COUNTERS
                || (delivered && resolution.is_none())
                || crises.contains_key(&id)
            {
                return None;
            }
            if resolution.is_none()
                && crises.values().any(|c: &Crisis| {
                    c.resolution.is_none()
                        && ((c.proposer == proposer && c.recipient == recipient)
                            || (c.proposer == recipient && c.recipient == proposer))
                })
            {
                return None;
            }
            crises.insert(
                id,
                Crisis {
                    id,
                    proposer,
                    recipient,
                    demand,
                    created,
                    deadline,
                    counters,
                    resolution,
                    delivered,
                },
            );
        }
        if !r.0.is_empty() {
            return None;
        }
        Some(Self { next_id, crises })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn counter_limit_and_invalid_inputs_leave_terms_unchanged() {
        let mut m = CrisisManager::default();
        assert_eq!(
            m.open("A", "A", Demand::TradeAgreement, 0, 1),
            Err(Error::InvalidParty)
        );
        assert_eq!(
            m.open("A", "B", Demand::Territory { parcel: 0 }, 0, 1),
            Err(Error::InvalidDemand)
        );
        assert_eq!(
            m.open("A", "B", Demand::TradeAgreement, u64::MAX, 1),
            Err(Error::InvalidDeadline)
        );
        let id = m.open("A", "B", Demand::TradeAgreement, 0, 10).unwrap();
        for i in 0..MAX_COUNTERS {
            let actor = if i % 2 == 0 { "B" } else { "A" };
            m.respond(
                id,
                actor,
                Decision::Counter(Demand::LiftSanctions),
                i as u64,
            )
            .unwrap();
        }
        let before = m.get(id).unwrap().clone();
        assert_eq!(
            m.respond(id, "B", Decision::Counter(Demand::TradeAgreement), 5),
            Err(Error::CounterLimit)
        );
        assert_eq!(m.get(id).unwrap(), &before);
    }
    #[test]
    fn counteroffer_changes_recipient_and_delivers_once() {
        let mut m = CrisisManager::default();
        let id = m
            .open("FRA", "DEU", Demand::TradeAgreement, 10, 24)
            .unwrap();
        assert_eq!(
            m.respond(id, "FRA", Decision::Accept, 11),
            Err(Error::WrongActor)
        );
        assert_eq!(
            m.open("DEU", "FRA", Demand::LiftSanctions, 11, 3),
            Err(Error::Duplicate)
        );
        m.respond(
            id,
            "DEU",
            Decision::Counter(Demand::Territory { parcel: 42 }),
            12,
        )
        .unwrap();
        assert_eq!(m.get(id).unwrap().deadline, 34);
        m.respond(id, "FRA", Decision::Accept, 13).unwrap();
        let out = m.take_outcomes();
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].proposer, "DEU");
        assert_eq!(out[0].recipient, "FRA");
        assert_eq!(out[0].resolution, Resolution::Accepted);
        assert!(CrisisManager::decode(&m.encode())
            .unwrap()
            .take_outcomes()
            .is_empty());
    }
    #[test]
    fn deadline_rejection_and_persistence() {
        let mut m = CrisisManager::default();
        let id = m.open("A", "B", Demand::LiftSanctions, 1, 5).unwrap();
        let second = m.open("C", "D", Demand::TradeAgreement, 1, 5).unwrap();
        m.respond(second, "D", Decision::Reject, 3).unwrap();
        assert_eq!(m.respond(id, "B", Decision::Accept, 6), Err(Error::Expired));
        let b = m.encode();
        for n in 0..b.len() {
            assert!(CrisisManager::decode(&b[..n]).is_none());
        }
        let mut restored = CrisisManager::decode(&b).unwrap();
        let outcomes = restored.take_outcomes();
        assert_eq!(outcomes[0].resolution, Resolution::Expired);
        assert_eq!(outcomes[1].resolution, Resolution::Rejected);
        restored.prune_delivered();
        assert!(restored.get(id).is_none());
        assert!(
            restored
                .open("A", "B", Demand::TradeAgreement, 7, 2)
                .unwrap()
                > second
        );
    }
}
