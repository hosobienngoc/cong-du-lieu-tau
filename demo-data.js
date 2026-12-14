// Dữ liệu mẫu để xem thử giao diện khi chưa nối API. Không phải dữ liệu thật.
(function () {
  function d(offsetDays) {
    var t = new Date();
    t.setDate(t.getDate() + offsetDays);
    return t.toISOString().slice(0, 10);
  }
  window.DEMO_DATA = {
    giayto: {
      ok: true, system: 'giayto', updatedAt: new Date().toISOString(),
      data: {
        ships: [
          { shipCode: 'TAU01', shipName: 'Tàu mẫu 01', imo: '0000001', flag: 'Việt Nam', type: 'Hàng rời', status: 'Hoạt động' },
          { shipCode: 'TAU02', shipName: 'Tàu mẫu 02', imo: '0000002', flag: 'Việt Nam', type: 'Container', status: 'Hoạt động' },
          { shipCode: 'TAU03', shipName: 'Tàu mẫu 03', imo: '0000003', flag: 'Việt Nam', type: 'Dầu', status: 'Sửa chữa' }
        ],
        documents: [
          { shipCode: 'TAU01', docName: 'Giấy chứng nhận đăng ký', docNumber: 'DK-001', issuer: 'Cục Hàng hải', issueDate: d(-700), expiryDate: d(400), status: '', link: '' },
          { shipCode: 'TAU01', docName: 'Giấy chứng nhận an toàn trang thiết bị', docNumber: 'AT-011', issuer: 'Đăng kiểm', issueDate: d(-330), expiryDate: d(20), status: '', link: '' },
          { shipCode: 'TAU02', docName: 'Giấy chứng nhận mạn khô', docNumber: 'MK-202', issuer: 'Đăng kiểm', issueDate: d(-1000), expiryDate: d(-5), status: '', link: '' },
          { shipCode: 'TAU02', docName: 'Bảo hiểm P&I', docNumber: 'PI-777', issuer: 'Công ty bảo hiểm', issueDate: d(-300), expiryDate: d(45), status: '', link: '' },
          { shipCode: 'TAU03', docName: 'Giấy chứng nhận ngăn ngừa ô nhiễm dầu', docNumber: 'OP-303', issuer: 'Đăng kiểm', issueDate: d(-200), expiryDate: d(900), status: '', link: '' }
        ]
      }
    },
    nhansu: {
      ok: true, system: 'nhansu', updatedAt: new Date().toISOString(),
      data: {
        crew: [
          { crewId: 'TV001', fullName: 'Thuyền viên A', position: 'Thuyền trưởng', shipCode: 'TAU01', phone: '', signOnDate: d(-120), signOffDate: '', certExpiry: d(300), status: 'Trên tàu' },
          { crewId: 'TV002', fullName: 'Thuyền viên B', position: 'Máy trưởng', shipCode: 'TAU01', phone: '', signOnDate: d(-90), signOffDate: '', certExpiry: d(30), status: 'Trên tàu' },
          { crewId: 'TV003', fullName: 'Thuyền viên C', position: 'Đại phó', shipCode: 'TAU02', phone: '', signOnDate: d(-60), signOffDate: '', certExpiry: d(-10), status: 'Trên tàu' },
          { crewId: 'TV004', fullName: 'Thuyền viên D', position: 'Thủy thủ', shipCode: 'TAU02', phone: '', signOnDate: d(-30), signOffDate: '', certExpiry: d(500), status: 'Trên tàu' },
          { crewId: 'TV005', fullName: 'Thuyền viên E', position: 'Thợ máy', shipCode: 'TAU04', phone: '', signOnDate: d(-15), signOffDate: '', certExpiry: d(200), status: 'Trên tàu' },
          { crewId: 'TV006', fullName: 'Thuyền viên F', position: 'Thủy thủ', shipCode: '', phone: '', signOnDate: '', signOffDate: d(-20), certExpiry: d(150), status: 'Nghỉ phép' }
        ]
      }
    }
  };
})();
