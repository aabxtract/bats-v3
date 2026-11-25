//! Simulates the vault's accounting with the program's own quote math and checks
//! that the floor (backing / supply) never goes down.
use bats_floor::math::{borrow_quote, redeem_quote};

struct Sim { liquid: u128, debt: u128, supply: u128, loans: Vec<(u128, u128)> }
impl Sim {
    fn floor(&self) -> f64 { (self.liquid + self.debt) as f64 / self.supply as f64 }
}

// tiny deterministic RNG
struct Rng(u64);
impl Rng { fn next(&mut self) -> u64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; self.0 } }

#[test]
fn floor_never_decreases() {
    for seed in 1..200u64 {
        let mut r = Rng(seed * 7919);
        let mut s = Sim { liquid: 10_000_000_000, debt: 0, supply: 1_000_000_000_000_000, loans: vec![] };
        for _ in 0..500 {
            let before = s.floor();
            match r.next() % 5 {
                0 => { s.liquid += (r.next() % 2_000_000_000) as u128; } // deposit
                1 => { // redeem
                    let amt = (r.next() as u128 % (s.supply / 100)).max(1);
                    let (pay, t) = redeem_quote(amt, s.liquid + s.debt, s.supply).unwrap();
                    if pay + t <= s.liquid && pay > 0 { s.liquid -= pay + t; s.supply -= amt; }
                }
                2 => { // borrow
                    let c = (r.next() as u128 % (s.supply / 100)).max(1);
                    let b = s.liquid + s.debt;
                    let (p, out, t, cr) = borrow_quote(c, b, s.supply, seed % 2 == 0).unwrap();
                    if p > 0 && s.debt + p <= b / 2 && out + t + cr <= s.liquid {
                        s.liquid -= out + t + cr; s.debt += p; s.loans.push((c, p));
                    }
                }
                3 => { if let Some((_, p)) = s.loans.pop() { s.liquid += p; s.debt -= p; } } // repay
                _ => { if let Some((c, p)) = s.loans.pop() { s.debt -= p; s.supply -= c; } } // settle (burn)
            }
            let after = s.floor();
            assert!(after + 1e-15 >= before, "seed {seed}: floor fell {before} -> {after}");
        }
    }
}
