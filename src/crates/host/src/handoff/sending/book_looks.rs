//! Looks for words out at once (#701). The extension looks for the same
//! words more than once while an earlier look is still out, and the looks
//! answer in any order, each saying its number. Found there by any look,
//! they went in. Absent is told by the last look sent, and holds only once
//! no other look is out: one that answers late may yet find them there
//! (review of #704 round 1 P1-01), and only from a look this run sent: one
//! from before a restart answers on a page of then (round 2 P1-02). An
//! extension that says no number answers as before: there or absent at once.

/// The looks for some words still out, and whether the last one sent found
/// them absent. Of this run only: looks out before a restart are not waited
/// for.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Looks {
    out: Vec<u32>,
    absent: bool,
}

/// What a look's answer comes to now.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Heard {
    /// They are there.
    There,
    /// They are not, and no look is out that may find them.
    Absent,
    /// Nothing yet: unread, an earlier look's absent, or a look still out.
    Wait,
}

impl Looks {
    /// Look `look` went out, the last now.
    pub fn sent(&mut self, look: u32) {
        self.out.push(look);
        self.absent = false;
    }
    /// Look `look` never reached the extension.
    pub fn unsent(&mut self, look: u32) {
        self.out.retain(|out| *out != look);
    }
    /// The answer `outcome` of look `look` (none said), `last` being the
    /// number of the last look sent.
    pub fn heard(&mut self, look: Option<u32>, outcome: &str, last: u32) -> Heard {
        let Some(look) = look else {
            return match outcome {
                "there" => Heard::There,
                "absent" => Heard::Absent,
                _ => Heard::Wait,
            };
        };
        let ours = self.out.contains(&look);
        self.out.retain(|out| *out != look);
        if outcome == "there" {
            return Heard::There;
        }
        self.absent |= ours && outcome == "absent" && look == last;
        if self.absent && self.out.is_empty() {
            Heard::Absent
        } else {
            Heard::Wait
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn absent_holds_once_every_look_out_has_answered() {
        let mut looks = Looks::default();
        looks.sent(1);
        looks.sent(2);
        assert_eq!(looks.heard(Some(2), "absent", 2), Heard::Wait, "1 is out");
        assert_eq!(looks.heard(Some(1), "unread", 2), Heard::Absent);
        let mut looks = Looks::default();
        looks.sent(1);
        looks.sent(2);
        assert_eq!(looks.heard(Some(2), "absent", 2), Heard::Wait);
        assert_eq!(looks.heard(Some(1), "there", 2), Heard::There);
        // An earlier look's absent is not now's.
        let mut looks = Looks::default();
        looks.sent(1);
        looks.sent(2);
        assert_eq!(looks.heard(Some(1), "absent", 2), Heard::Wait);
        assert_eq!(looks.heard(Some(2), "unread", 2), Heard::Wait);
        // Not one this run sent: its absent says nothing.
        let mut looks = Looks::default();
        assert_eq!(looks.heard(Some(1), "absent", 1), Heard::Wait);
        // No number: as before.
        assert_eq!(Looks::default().heard(None, "absent", 0), Heard::Absent);
    }
}
