import React from 'react';

export default function Fees(props: any): any {
    const { fees } = props;

    if (fees.length === 0) {
        return null;
    }

    return (
        <div className="dealer-fee-list">
            <p>Dealer Fees:</p>
            <ul>
                {fees.map((fee: any) => {
                    return <li key={fee.name}>{`${fee.name}: ${fee.amount}`}</li>;
                })}
            </ul>
        </div>
    );
}
