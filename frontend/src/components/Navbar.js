import React from 'react';
import Link from "next/link";
import '../styles/Navbar.css';


function Navbar() {
  return (
    <div className = "navbar">
      <div className='leftSide'></div>
        <span className="logo-text">BeeSafe</span>
      <div className='rightSide'></div>
        <Link href="/"> Home </Link>
        <Link href="/dashboard"> Dashboard </Link>
        <Link href="/dashboard/appointments"> Appointments </Link>
        <Link href="/dashboard/patients"> Patients </Link>
        <Link href="/dashboard/caregivers"> Caregivers </Link>
    </div>
  )
}

export default Navbar
