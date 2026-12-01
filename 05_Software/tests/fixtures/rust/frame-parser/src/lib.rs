//! Planted findings for the firmware-rust-quality tests; ../../README.md lists them.
#![no_std]

pub fn checksum(frame: &[u8]) -> u8 {
    if frame.len() < 2 {
        return 0;
    }
    let len = frame[1] as usize;
    let mut sum: u8 = 0;
    for i in 0..len {
        sum = sum.wrapping_add(frame[2 + i]);
    }
    sum
}

pub fn first(frame: &[u8]) -> u8 {
    *frame.first().unwrap()
}

pub unsafe fn read_reg(addr: usize) -> u32 {
    core::ptr::read_volatile(addr as *const u32)
}

pub fn scale(value: u32, factor: u32) -> u32 {
    let mut out = value;
    out = out * factor;
    out
}
